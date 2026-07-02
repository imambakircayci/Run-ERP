#!/usr/bin/env python3
"""OFU — GENİŞLETİLMİŞ NEGATİF / EDGE entegrasyon testleri.

Amaç: süreci KUSURSUZLAŞTIRMAK için negatif ve sınır (edge) senaryolara odaklanıp YENİ
hatalar bulmak. Mevcut cross-process suite'in (ofu_cross_process_tests.py) ötesinde:
durum-geçişi ihlalleri, kısmi teslimat/fatura kombinasyonları, çift/eşzamanlı işlemler,
kur uyumsuzluğu, UOM'un diğer süreçlerde, mid-flow pasifleştirme, BOM/üretim sınırları,
iade zincirleri, stok edge'leri.

NEG = istenen davranış RED; sistem izin verirse → 🐞 BUG. POS/EDGE = doğru davranış.
Çalıştırma: python docs/qa/scripts/ofu_edge_negative_tests.py
Hesap: test@ofu.com / Ofu2026!Demo. Veri [OFU-EDGE] işaretli.
"""
from __future__ import annotations
import base64, json, sys, uuid, itertools, traceback
from datetime import date, timedelta
import httpx

for s in (sys.stdout, sys.stderr):
    try: s.reconfigure(encoding="utf-8")
    except Exception: pass

BASE="http://localhost:8000"; EMAIL="test@ofu.com"; PW="Ofu2026!Demo"
TODAY=date.today().isoformat(); RUN=uuid.uuid4().hex[:5].upper(); _SEQ=itertools.count(1)
MARK="[OFU-EDGE]"

class ApiError(Exception):
    def __init__(s,m,p,st,b): s.status=st; s.body=b; super().__init__(f"{m} {p} -> {st}: {str(b)[:180]}")
class Api:
    def __init__(s,t,tid): s.c=httpx.Client(base_url=BASE,headers={"Authorization":"Bearer "+t,"X-Tenant-ID":tid,"Content-Type":"application/json"},timeout=60)
    def rq(s,m,p,b=None,q=None):
        r=s.c.request(m,p,json=b,params=q)
        if r.status_code>=400:
            try: jb=r.json()
            except Exception: jb=r.text
            raise ApiError(m,p,r.status_code,jb)
        return r.json() if r.content else None
    def g(s,p,**q): return s.rq("GET",p,q=q or None)
    def post(s,p,b=None): return s.rq("POST",p,b)
    def patch(s,p,b=None): return s.rq("PATCH",p,b)
    def delete(s,p): return s.rq("DELETE",p)
def D(r): return r["data"] if isinstance(r,dict) and "data" in r else r
def f(x):
    try: return float(x)
    except: return None
def login():
    r=httpx.post(BASE+"/api/v1/auth/login",json={"email":EMAIL,"password":PW},timeout=30).json()
    tok=r["data"]["access_token"]; b=tok.split(".")[1]; b+="="*(-len(b)%4)
    return tok, json.loads(base64.urlsafe_b64decode(b))["tenant_id"]

class Ctx:
    def __init__(s,a): s.a=a; s.uom={}; s.wh=""; s.branch=""
    def resolve(s):
        s.uom={u["code"]:u["id"] for u in D(s.a.g("/api/v1/units-of-measure"))}
        whs=D(s.a.g("/api/v1/warehouses")); s.wh=next((w["id"] for w in whs if w.get("is_default")),whs[0]["id"])
        brs=D(s.a.g("/api/v1/accounting/branches")); s.branch=(next((b for b in brs if b.get("is_default")),brs[0]))["id"]
    def pcode(s,p):
        # Tam 10 karakter, alfanümerik, son karakter rakam (backend kuralı). RUN(5)+seq(5 hane).
        return f"{RUN}{next(_SEQ):05d}"[:10]
    def material(s,*,name,mt="trading_good",proc="purchase",uc="ADET",allow_neg=True,active=True,sblock=False,pblock=False):
        n=next(_SEQ)
        return D(s.a.post("/api/v1/materials",{"material_number":f"EG{RUN}{n:03d}"[:38],"name":f"{MARK} {name}",
            "material_type":mt,"procurement_type":proc,"base_unit_of_measure_id":s.uom[uc],
            "purchase_price":"100","sales_price":"150","currency":"TRY","stock_management_enabled":True,
            "allow_negative_stock":allow_neg,"is_active":active,"sales_blocked":sblock,"purchase_blocked":pblock,"all_branches":True}))["id"]
    def partner(s,*,name,cust=False,sup=False,credit_limit=None):
        body={"code":s.pcode("EG"),"partner_type":"ORGANIZATION","country":"TR","legal_name":f"{name} {MARK}",
            "search_name":name,"tax_id":str(1000000000+(abs(hash(name+RUN+str(next(_SEQ))))%8999999999)),
            "tax_office":"İstanbul","roles":{"is_customer":cust,"is_supplier":sup,"is_personnel":False},"all_branches":True,
            "addresses":[{"label":"M","type":"HQ","country":"TR","city":"İstanbul","district":"Şişli","line1":"No:1",
                "is_default_invoice":True,"is_default_delivery":True}]}
        if credit_limit is not None: body["credit_limit"]=str(credit_limit); body["credit_limit_currency"]="TRY"
        if cust: body["customer"]={"sales_term_days":30}
        if sup: body["supplier"]={"purchase_term_days":30}
        return D(s.a.post("/api/v1/partners",body))["id"]
    def stock_in(s,mid,qty,uc="ADET"): s.a.post("/api/v1/stock/movements",{"movement_type":"501","material_id":mid,
        "quantity":str(qty),"unit_of_measure_id":s.uom[uc],"warehouse_id":s.wh,"note":MARK})
    def order(s,cust,mid,qty,uc="ADET",policy="REQUIRED",price="100",currency="TRY"):
        body={"partner_id":cust,"order_date":TODAY,"currency_code":currency,
            "delivery_note_policy":policy,"warehouse_id":s.wh,"notes":MARK,
            "lines":[{"material_id":mid,"unit_of_measure_id":s.uom[uc],"quantity":str(qty),"unit_price":price,"vat_rate":"20","otv_rate":"0"}]}
        if currency!="TRY":
            body["exchange_rate"]="35"; body["exchange_rate_date"]=TODAY
        return D(s.a.post("/api/v1/sales/orders",body))
    def confirm(s,oid): return s.a.post(f"/api/v1/sales/orders/{oid}/confirm")
    def deliver(s,o,qty): return D(s.a.post("/api/v1/sales/deliveries",{"sales_order_id":o["id"],"delivery_date":TODAY,
        "note":MARK,"warehouse_id":s.wh,"lines":[{"sales_order_line_id":o["lines"][0]["id"],"quantity":str(qty)}]}))
    def invoice(s,o,qty,dids=None):
        body={"sales_order_id":o["id"],"invoice_date":TODAY,"note":MARK,"warehouse_id":s.wh,
            "lines":[{"sales_order_line_id":o["lines"][0]["id"],"quantity":str(qty)}]}
        if dids: body["sales_delivery_ids"]=dids
        return D(s.a.post("/api/v1/sales/invoices",body))

class Rep:
    def __init__(s): s.rows=[]
    def rec(s,tid,cat,pol,ok,detail):
        s.rows.append((tid,cat,pol,ok,detail))
        m="✓" if ok else ("🐞 BUG" if pol=="NEG" else "✗")
        print(f"  [{tid}] {cat} {pol}: {m} — {detail}")
def reject(fn):
    try: fn(); return (False,None)
    except ApiError as e: return (True,e.status)

def run(ctx,R):
    a=ctx.a
    # ════ N · DURUM GEÇİŞİ İHLALLERİ ════
    cu=ctx.partner(name="N müşteri",cust=True); m=ctx.material(name="N-mat"); ctx.stock_in(m,200)
    # N1: onaysız (DRAFT) siparişe teslimat
    o=ctx.order(cu,m,10)
    rj,st=reject(lambda: ctx.deliver(o,10)); R.rec("N1","Durum","NEG",rj,f"DRAFT siparişe teslimat: {'red '+str(st) if rj else 'İZİN'}")
    # N2: REQUIRED siparişte teslimatsız fatura
    o2=ctx.order(cu,m,10); ctx.confirm(o2["id"])
    rj,st=reject(lambda: ctx.invoice(o2,10)); R.rec("N2","Durum","NEG",rj,f"REQUIRED'da teslimatsız fatura: {'red '+str(st) if rj else 'İZİN'}")
    # N3: çift confirm
    rj,st=reject(lambda: ctx.confirm(o2["id"])); R.rec("N3","Durum","NEG",rj,f"zaten onaylı siparişi tekrar onayla: {'red '+str(st) if rj else 'İZİN (idempotent?)'}")
    # N4: iptal edilmiş siparişe teslimat
    o3=ctx.order(cu,m,5); ctx.confirm(o3["id"])
    try: a.post(f"/api/v1/sales/orders/{o3['id']}/cancel"); cancelled=True
    except ApiError: cancelled=False
    if cancelled:
        rj,st=reject(lambda: ctx.deliver(o3,5)); R.rec("N4","Durum","NEG",rj,f"iptal edilmiş siparişe teslimat: {'red '+str(st) if rj else 'İZİN'}")
    else:
        R.rec("N4","Durum","NEG",False,"onaylı sipariş iptal edilemedi (önkoşul kurulamadı)")

    # ════ K · KISMİ KOMBİNASYONLAR ════
    ck=ctx.partner(name="K müşteri",cust=True); mk=ctx.material(name="K-mat"); ctx.stock_in(mk,200)
    o=ctx.order(ck,mk,10); ctx.confirm(o["id"])
    d1=ctx.deliver(o,6)
    # K1: kalan 4 iken 6 daha teslimat (toplam 12 > 10)
    rj,st=reject(lambda: ctx.deliver(o,6)); R.rec("K1","Kombinasyon","NEG",rj,f"10 siparişe 6+6 teslimat: {'red '+str(st) if rj else 'İZİN'}")
    d2=ctx.deliver(o,4)
    inv1=ctx.invoice(o,6,[d1["id"]])
    # K3: aynı teslimatı ikinci kez faturala
    rj,st=reject(lambda: ctx.invoice(o,6,[d1["id"]])); R.rec("K3","Kombinasyon","NEG",rj,f"aynı teslimatı çift faturala: {'red '+str(st) if rj else 'İZİN'}")
    # K2: kalan 4 iken 6 fatura (toplam 12 > teslim 10)
    rj,st=reject(lambda: ctx.invoice(o,6,[d2["id"]])); R.rec("K2","Kombinasyon","NEG",rj,f"teslim 10'a 6+6 fatura: {'red '+str(st) if rj else 'İZİN'}")

    # ════ C · KUR / PARA BİRİMİ ════
    cc=ctx.partner(name="C müşteri",cust=True); mc=ctx.material(name="C-mat"); ctx.stock_in(mc,100)
    # C1: çoklu-sipariş tek fatura farklı para birimi
    oa=ctx.order(cc,mc,3,currency="TRY"); ctx.confirm(oa["id"])
    ob=ctx.order(cc,mc,3,currency="USD"); ctx.confirm(ob["id"])
    def mixed_cur():
        a.post("/api/v1/sales/invoices",{"sales_order_id":oa["id"],"invoice_date":TODAY,"note":MARK,"warehouse_id":ctx.wh,
            "sales_order_ids":[oa["id"],ob["id"]],
            "lines":[{"sales_order_line_id":oa["lines"][0]["id"],"quantity":"3"},
                     {"sales_order_line_id":ob["lines"][0]["id"],"quantity":"3"}]})
    rj,st=reject(mixed_cur); R.rec("C1","Kur","NEG",rj,f"TRY+USD çoklu-sipariş tek fatura: {'red '+str(st) if rj else 'İZİN'}")

    # ════ U · UOM DİĞER SÜREÇLER (X-5 yayılımı) ════
    sup=ctx.partner(name="U tedarikçi",sup=True)
    mu=ctx.material(name="U-mat-kg",uc="KG")  # temel birim KG
    # U1: mal kabulde yanlış birim (LT)
    rj,st=reject(lambda: a.post("/api/v1/purchase-receipts/direct-post",{"partner_id":sup,"receipt_date":TODAY,
        "currency_code":"TRY","reference_no":MARK,"lines":[{"material_id":mu,"unit_of_measure_id":ctx.uom["LT"],
        "quantity":"10","unit_price":"50","vat_rate_percent":"20","warehouse_id":ctx.wh}]}))
    R.rec("U1","UOM/Satınalma","NEG",rj,f"KG malzemeyi LT ile mal kabul: {'red '+str(st) if rj else 'İZİN'}")
    # U2: stok hareketinde yanlış birim
    rj,st=reject(lambda: a.post("/api/v1/stock/movements",{"movement_type":"501","material_id":mu,
        "quantity":"5","unit_of_measure_id":ctx.uom["LT"],"warehouse_id":ctx.wh,"note":MARK}))
    R.rec("U2","UOM/Stok","NEG",rj,f"KG malzemeye LT stok hareketi: {'red '+str(st) if rj else 'İZİN'}")

    # ════ M · MID-FLOW PASİFLEŞTİRME ════
    cm=ctx.partner(name="M müşteri",cust=True); mm=ctx.material(name="M-mat"); ctx.stock_in(mm,100)
    o=ctx.order(cm,mm,10); ctx.confirm(o["id"])
    a.patch(f"/api/v1/materials/{mm}",{"is_active":False})  # onay sonrası pasifleştir
    # M1: pasifleşen malzemenin açık siparişine teslimat (iş kararı: izin verilebilir, ama gözlemle)
    try:
        ctx.deliver(o,10); R.rec("M1","Mid-flow","EDGE",True,"pasifleşen malzemenin AÇIK siparişi teslim edildi (mevcut belge korunur — kabul edilebilir)")
    except ApiError as e:
        R.rec("M1","Mid-flow","EDGE",True,f"pasifleşen malzemenin teslimatı bloklandı ({e.status}) — katı politika")
    # M2: aynı malzemeyle YENİ sipariş engellenmeli (regresyon kontrolü)
    rj,st=reject(lambda: ctx.order(cm,mm,1)); R.rec("M2","Mid-flow","NEG",rj,f"pasif malzemeyle yeni sipariş: {'red '+str(st) if rj else 'İZİN'}")

    # ════ B · BOM / ÜRETİM SINIRLARI ════
    comp=ctx.material(name="B-bilesen",mt="raw_material",proc="purchase",uc="KG"); ctx.stock_in(comp,100,"KG")
    fin=ctx.material(name="B-mamul",mt="finished_good",proc="production",uc="ADET")
    # B1: self-referans BOM (mamul bileşeni kendisi)
    def self_bom():
        a.post("/api/v1/bom",{"material_id":fin,"bom_code":f"EGB{RUN}1"[:38],"name":f"{MARK} self","base_unit_id":ctx.uom["ADET"],
            "base_quantity":"1","status":"DRAFT","lines":[{"line_number":1,"component_material_id":fin,"quantity":"1","unit_of_measure_id":ctx.uom["ADET"]}]})
    rj,st=reject(self_bom); R.rec("B1","BOM","NEG",rj,f"mamul kendi bileşeni (self-referans BOM): {'red '+str(st) if rj else 'İZİN'}")
    # geçerli BOM kur
    bom=D(a.post("/api/v1/bom",{"material_id":fin,"bom_code":f"EGB{RUN}2"[:38],"name":f"{MARK} bom","base_unit_id":ctx.uom["ADET"],
        "base_quantity":"1","status":"DRAFT","lines":[{"line_number":1,"component_material_id":comp,"quantity":"2","unit_of_measure_id":ctx.uom["KG"],"is_critical":False}]}))
    a.post(f"/api/v1/bom/{bom['id']}/activate")
    po=D(a.post("/api/v1/production",{"material_id":fin,"planned_quantity":"10","warehouse_id":ctx.wh,"notes":MARK}))
    try: a.post(f"/api/v1/production/{po['id']}/release")
    except ApiError: pass
    # B2: planlanandan fazla teyit (10 plan, 15 teyit)
    rj,st=reject(lambda: a.post(f"/api/v1/production/{po['id']}/confirm",{"quantity":"15","note":MARK}))
    R.rec("B2","Üretim","NEG",rj,f"10 planlıya 15 teyit: {'red '+str(st) if rj else 'İZİN'}")
    # B3: çift release
    rj,st=reject(lambda: a.post(f"/api/v1/production/{po['id']}/release"))
    R.rec("B3","Üretim","NEG",rj,f"zaten RELEASED emri tekrar release: {'red '+str(st) if rj else 'İZİN (idempotent?)'}")
    # B4: fire > teyit (scrap mantık sınırı) — gözlem
    try:
        r=D(a.post(f"/api/v1/production/{po['id']}/confirm",{"quantity":"5","scrap_quantity":"1000","note":MARK}))
        R.rec("B4","Üretim","EDGE",True,f"aşırı fire(1000) kabul edildi, scrap={f(r.get('scrap_quantity'))} (sınır kontrolü gözden geçirilebilir)")
    except ApiError as e:
        R.rec("B4","Üretim","EDGE",True,f"aşırı fire reddedildi ({e.status})")

    # ════ S · STOK EDGE ════
    ms=ctx.material(name="S-mat"); ctx.stock_in(ms,50)
    # S1: aynı depoya malzeme transferi (kaynak=hedef malzeme)
    rj,st=reject(lambda: a.post("/api/v1/stock/transfer",{"source_material_id":ms,"target_material_id":ms,
        "quantity":"5","warehouse_id":ctx.wh,"note":MARK}))
    R.rec("S1","Stok","NEG",rj,f"malzemeyi kendine transfer (kaynak=hedef): {'red '+str(st) if rj else 'İZİN'}")
    # S2: negatif miktar stok hareketi
    rj,st=reject(lambda: a.post("/api/v1/stock/movements",{"movement_type":"501","material_id":ms,
        "quantity":"-5","unit_of_measure_id":ctx.uom["ADET"],"warehouse_id":ctx.wh,"note":MARK}))
    R.rec("S2","Stok","NEG",rj,f"negatif miktar stok girişi: {'red '+str(st) if rj else 'İZİN'}")
    # S3: rezervli stoğu sıfırlama (açık rezerv varken reset)
    cs=ctx.partner(name="S müşteri",cust=True); mr=ctx.material(name="S-rez",allow_neg=False); ctx.stock_in(mr,40)
    ores=ctx.order(cs,mr,30); ctx.confirm(ores["id"])  # 30 rezerve
    try:
        a.post("/api/v1/stock/reset-balance",{"material_id":mr,"note":MARK})
        # reset sonrası rezerv tutarsız mı? bakiyeyi oku
        b=D(a.g(f"/api/v1/stock/balances/{mr}"))
        onh=f(b.get("on_hand_quantity")) if isinstance(b,dict) else (sum(f(x.get("on_hand_quantity")) or 0 for x in b) if isinstance(b,list) else None)
        rsv=f(b.get("reserved_quantity")) if isinstance(b,dict) else (sum(f(x.get("reserved_quantity")) or 0 for x in b) if isinstance(b,list) else None)
        bad = (onh is not None and rsv is not None and rsv>onh)
        R.rec("S3","Stok/Rezerv","EDGE",not bad,f"açık rezervli(30) stok sıfırlandı → eldeki={onh}, rezerve={rsv}"+(" — TUTARSIZ (rezerve>eldeki)" if bad else ""))
    except ApiError as e:
        R.rec("S3","Stok/Rezerv","EDGE",True,f"rezervli stok sıfırlama reddedildi ({e.status}) — güvenli")

    # ════ R · İADE ZİNCİRLERİ ════
    cr=ctx.partner(name="R müşteri",cust=True); mri=ctx.material(name="R-mat"); ctx.stock_in(mri,100)
    o=ctx.order(cr,mri,10,price="200"); ctx.confirm(o["id"]); d=ctx.deliver(o,10); inv=ctx.invoice(o,10,[d["id"]])
    rl=D(a.g(f"/api/v1/sales/invoices/{inv['id']}/returnable-lines")) or []
    if rl:
        srcl=rl[0]["source_invoice_line_id"]
        def cn(q):
            c=D(a.post("/api/v1/sales/invoices/credit-notes/draft",{"source_invoice_id":inv["id"],"invoice_date":TODAY,
                "note":MARK,"return_reason":MARK,"lines":[{"source_invoice_line_id":srcl,"quantity":str(q)}]}))
            return D(a.post(f"/api/v1/sales/invoices/{c['id']}/credit-note/post"))
        cn(6)  # ilk iade 6
        # R1: ikinci iade 6 (toplam 12 > 10 faturalı)
        rj,st=reject(lambda: cn(6)); R.rec("R1","İade zinciri","NEG",rj,f"10 faturalıya 6+6 iade (çoklu CN): {'red '+str(st) if rj else 'İZİN'}")
        cn(4)  # kalan 4 iade → toplam 10 (tam)
        # R2: tam iade sonrası 1 daha
        rj,st=reject(lambda: cn(1)); R.rec("R2","İade zinciri","NEG",rj,f"tam iade sonrası ekstra iade: {'red '+str(st) if rj else 'İZİN'}")
    else:
        R.rec("R1","İade zinciri","NEG",False,"returnable-lines boş")

def main():
    tok,tid=login(); a=Api(tok,tid); ctx=Ctx(a); ctx.resolve()
    print(f"== OFU Genişletilmiş Negatif/Edge Testleri (run {RUN}) ==\n")
    R=Rep()
    try: run(ctx,R)
    except Exception as e:
        print("AKIŞ HATASI:",e); traceback.print_exc()
    print("\n"+"═"*64)
    neg=[r for r in R.rows if r[2]=="NEG"]; pe=[r for r in R.rows if r[2] in ("POS","EDGE")]
    bugs=[r for r in neg if not r[3]]; pefail=[r for r in pe if not r[3]]
    print(f"  NEGATİF: {sum(1 for r in neg if r[3])}/{len(neg)} doğru reddetti · POZİTİF/EDGE: {sum(1 for r in pe if r[3])}/{len(pe)} OK")
    if bugs:
        print(f"\n  🐞 {len(bugs)} YENİ SÜREÇ AÇIĞI (negatif ama İZİN verildi):")
        for tid,cat,_,_,det in bugs: print(f"    ✗ [{tid}] {cat} — {det}")
    else:
        print("\n  ✓ Tüm negatifler doğru reddedildi.")
    if pefail:
        print(f"\n  ⚠ {len(pefail)} EDGE/POZİTİF SORUN:")
        for tid,cat,_,_,det in pefail: print(f"    ✗ [{tid}] {cat} — {det}")
    with open("docs/qa/scripts/ofu_edge_findings.json","w",encoding="utf-8") as fp:
        json.dump([{"id":r[0],"cat":r[1],"pol":r[2],"ok":r[3],"detail":r[4]} for r in R.rows],fp,ensure_ascii=False,indent=2)
    print("═"*64)

if __name__=="__main__": main()
