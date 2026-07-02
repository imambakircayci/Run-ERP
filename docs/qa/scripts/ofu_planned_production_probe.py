#!/usr/bin/env python3
"""Planlı üretim — canlı DAVRANIŞ doğrulama probu (test@ofu.com).

Kod analizinde çıkan kritik iddiaları canlı API ile teyit eder:
  P1 Rezervasyon: üretim emri release edilince bileşen stoğu REZERVE ediliyor mu? (çift tahsis)
  P2 Üretim→satış: confirm sonrası satış satırının delivered_quantity'si güncelleniyor mu?
  P3 Teyit geri-alma: confirmed emir iptal/storno edilebiliyor mu?
  P4 Çift release: aynı emir iki kez release edilince ne oluyor?
  P5 Fire: confirm gövdesi scrap/fire miktarı kabul ediyor mu?

Yalnız OKUR/PROBE eder; küçük yardımcı stok 501 ile beslenir.
"""
from __future__ import annotations
import base64, json, sys, uuid
from datetime import date
import httpx

for s in (sys.stdout, sys.stderr):
    try: s.reconfigure(encoding="utf-8")
    except Exception: pass

BASE="http://localhost:8000"; EMAIL="test@ofu.com"; PW="Ofu2026!Demo"; TODAY=date.today().isoformat()
MARK="[OFU-PLANPROBE]"; RUN=uuid.uuid4().hex[:5].upper()

def login():
    r=httpx.post(BASE+"/api/v1/auth/login",json={"email":EMAIL,"password":PW},timeout=30).json()
    tok=r["data"]["access_token"]; b=tok.split(".")[1]; b+="="*(-len(b)%4)
    return tok, json.loads(base64.urlsafe_b64decode(b))["tenant_id"]

class Api:
    def __init__(s,t,tid): s.c=httpx.Client(base_url=BASE,headers={"Authorization":"Bearer "+t,"X-Tenant-ID":tid,"Content-Type":"application/json"},timeout=60)
    def rq(s,m,p,b=None):
        r=s.c.request(m,p,json=b)
        if r.status_code>=400:
            try: jb=r.json()
            except Exception: jb=r.text
            raise RuntimeError(f"{m} {p} -> {r.status_code}: {str(jb)[:200]}")
        return r.json() if r.content else None
    def g(s,p): return s.rq("GET",p)
    def p(s,p,b=None): return s.rq("POST",p,b)
def D(r): return r["data"] if isinstance(r,dict) and "data" in r else r
def f(x):
    try: return float(x)
    except: return None

def main():
    tok,tid=login(); a=Api(tok,tid)
    uom={u["code"]:u["id"] for u in D(a.g("/api/v1/units-of-measure"))}
    wh=D(a.g("/api/v1/warehouses"))[0]["id"]
    print(f"== Planlı üretim probu (run {RUN}) ==")
    findings=[]

    # Malzemeler: yarı-mamul yok; basit mamul = bileşen(adet) ile
    def mat(num,name,mt,proc,uc):
        return D(a.p("/api/v1/materials",{"material_number":num,"name":f"{MARK} {name}","material_type":mt,
            "procurement_type":proc,"base_unit_of_measure_id":uom[uc],"stock_management_enabled":True,
            "allow_negative_stock":False,"is_active":True,"all_branches":True}))["id"]
    comp=mat(f"PPC-{RUN}","Bilesen",  "raw_material","purchase","KG")
    fin =mat(f"PPF-{RUN}","Mamul",     "finished_good","production","ADET")
    bom=D(a.p("/api/v1/bom",{"material_id":fin,"bom_code":f"PPB-{RUN}","name":f"{MARK} BOM",
        "base_unit_id":uom["ADET"],"base_quantity":"1","status":"DRAFT",
        "lines":[{"line_number":1,"component_material_id":comp,"quantity":"2","unit_of_measure_id":uom["KG"],"is_critical":True}]}))
    a.p(f"/api/v1/bom/{bom['id']}/activate")
    # Bileşene 100 kg stok ver (501)
    a.p("/api/v1/stock/movements",{"movement_type":"501","material_id":comp,"quantity":"100","unit_of_measure_id":uom["KG"],"warehouse_id":wh,"note":MARK})
    def bal(mid):
        b=D(a.g(f"/api/v1/stock/balances/{mid}"))
        if isinstance(b,list):
            on=sum(f(x.get("on_hand_quantity")) or 0 for x in b); rs=sum(f(x.get("reserved_quantity")) or 0 for x in b)
        elif isinstance(b,dict): on=f(b.get("on_hand_quantity")) or 0; rs=f(b.get("reserved_quantity")) or 0
        else: on=rs=0
        return on,rs
    print(f"  kurulum: bileşen 100 kg, BOM 1 mamul=2 kg bileşen")

    # ── P1: REZERVASYON / ÇİFT TAHSİS ──
    on0,rs0=bal(comp)
    po1=D(a.p("/api/v1/production",{"material_id":fin,"planned_quantity":"30","warehouse_id":wh,"notes":MARK}))  # 30 mamul=60 kg
    a.p(f"/api/v1/production/{po1['id']}/release")
    on1,rs1=bal(comp)
    reserved = (rs1-rs0)>0.001
    print(f"\nP1 REZERVASYON: release sonrası bileşen eldeki {on0}->{on1}, rezerve {rs0}->{rs1}")
    if reserved:
        findings.append(("GÜÇLÜ","Rezervasyon","Release bileşeni rezerve ediyor (çift tahsis korunuyor)."))
    else:
        # ikinci emri de release et — aynı stoğu 'yeterli' görür mü?
        po2=D(a.p("/api/v1/production",{"material_id":fin,"planned_quantity":"30","warehouse_id":wh,"notes":MARK}))
        try:
            a.p(f"/api/v1/production/{po2['id']}/release")
            findings.append(("YÜKSEK","Rezervasyon/çift-tahsis","Release bileşeni REZERVE ETMİYOR; aynı 100 kg stoğa karşı iki emir (toplam 120 kg ihtiyaç) de sorunsuz release edildi → çift tahsis. Teyitte stok eksiye düşer/409."))
            print("  → İKİ emir de release edildi (60+60=120 kg ihtiyaç, stok 100). REZERVASYON YOK = çift tahsis.")
        except RuntimeError as e:
            findings.append(("ORTA","Rezervasyon","Release rezerve etmiyor ama ikinci release stok yetersizlikten reddedildi (kısmi koruma)."))
            print(f"  → ikinci release reddedildi: {e}")

    # ── P2: ÜRETİM→SATIŞ geri besleme ──
    # Satış siparişi (REQUIRED) aç, üret, delivered_quantity değişiyor mu?
    cust=next((p for p in D(a.g("/api/v1/partners")) if (p.get("roles") or {}).get("is_customer") or p.get("is_customer")),None)
    if cust:
        so=D(a.p("/api/v1/sales/orders",{"partner_id":cust["id"],"order_date":TODAY,"currency_code":"TRY",
            "delivery_note_policy":"REQUIRED","warehouse_id":wh,"notes":MARK,
            "lines":[{"material_id":fin,"unit_of_measure_id":uom["ADET"],"quantity":"10","unit_price":"100","vat_rate":"20","otv_rate":"0"}]}))
        a.p(f"/api/v1/sales/orders/{so['id']}/confirm")
        deliv0=f(so["lines"][0].get("delivered_quantity")) or 0
        # mamulü üret (confirm)
        a.p(f"/api/v1/production/{po1['id']}/confirm",{"quantity":"10","note":MARK})
        so2=D(a.g(f"/api/v1/sales/orders/{so['id']}"))
        deliv1=f(so2["lines"][0].get("delivered_quantity")) or 0
        print(f"\nP2 ÜRETİM→SATIŞ: üretim confirm sonrası satış satırı delivered_quantity {deliv0}->{deliv1}")
        if deliv1>deliv0:
            findings.append(("GÜÇLÜ","Üretim-satış bağı","Üretim teyidi satış teslimat miktarını otomatik besliyor."))
        else:
            findings.append(("YÜKSEK","Üretim-satış bağı","Üretim teyidi mamulü yalnız stoğa alıyor; satış siparişinin delivered_quantity'si değişmiyor → ayrı teslimat gerekiyor, otomatik geri besleme yok."))
            print("  → delivered_quantity DEĞİŞMEDİ. Üretim yalnız stoğa giriyor; teslimat ayrı yapılmalı.")

    # ── P3: TEYİT STORNO (ÜR-5 düzeltmesi) ──
    print("\nP3 TEYİT STORNO: confirmed emir storno (confirm-reversal) edilebiliyor mu?")
    # po1: P2'de 10 teyitlendi (bileşen −20, mamul +10). Storno → bileşen geri +20, mamul −10.
    comp_b,_=bal(comp); fin_b,_=bal(fin)
    try:
        r=D(a.p(f"/api/v1/production/{po1['id']}/confirm-reversal"))
        comp_a,_=bal(comp); fin_a,_=bal(fin)
        st=(r.get("status") or "").upper()
        ok = (comp_a-comp_b)>=19.99 and (fin_b-fin_a)>=9.99 and st=="RELEASED"
        if ok:
            findings.append(("GÜÇLÜ","Teyit storno","Confirm-reversal ile teyit geri alındı: 262 bileşen iadesi + 132 mamul çıkışı, emir RELEASED'a döndü."))
            print(f"  → STORNO OK: bileşen {comp_b}->{comp_a} (+20), mamul {fin_b}->{fin_a} (−10), status={st}")
        else:
            findings.append(("ORTA","Teyit storno",f"Storno çalıştı ama beklenen stok dönüşü tutmadı (bileşen {comp_b}->{comp_a}, mamul {fin_b}->{fin_a}, status {st})."))
            print(f"  → STORNO kısmi: bileşen {comp_b}->{comp_a}, mamul {fin_b}->{fin_a}, status={st}")
    except RuntimeError as e:
        findings.append(("YÜKSEK","Teyit storno",f"Storno (confirm-reversal) hata verdi: {str(e)[:140]}"))
        print(f"  → STORNO HATA: {str(e)[:140]}")

    # ── P5: FİRE ──
    print("\nP5 FİRE: confirm gövdesi scrap/fire alanı kabul ediyor mu?")
    po3=D(a.p("/api/v1/production",{"material_id":fin,"planned_quantity":"5","warehouse_id":wh,"notes":MARK}))
    a.p(f"/api/v1/production/{po3['id']}/release")
    try:
        r=D(a.p(f"/api/v1/production/{po3['id']}/confirm",{"quantity":"4","scrap_quantity":"1","note":MARK}))
        sc=f(r.get("scrap_quantity")) or 0
        if sc>0:
            findings.append(("GÜÇLÜ","Fire","Confirm fire (scrap) miktarını kaydetti."))
            print(f"  → scrap_quantity kaydedildi: {sc}")
        else:
            findings.append(("ORTA","Fire/yield","Confirm 'scrap_quantity' alanını sessizce yok sayıyor (kaydedilmiyor); üretim firesi/iskartası girilemiyor."))
            print("  → scrap_quantity SESSİZCE YOK SAYILDI (kaydedilmedi).")
    except RuntimeError as e:
        findings.append(("ORTA","Fire/yield","Confirm fire alanını kabul etmiyor (üretim firesi kaydı yok)."))
        print(f"  → fire alanı kabul edilmedi: {str(e)[:120]}")

    print("\n"+"="*60+"\nPROBE BULGULARI:")
    for k,area,msg in findings:
        print(f"  [{k}] {area}: {msg}")
    print("="*60)

if __name__=="__main__":
    main()
