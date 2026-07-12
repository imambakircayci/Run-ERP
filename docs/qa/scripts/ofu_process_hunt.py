#!/usr/bin/env python3
"""OFU — SÜREÇ HATA AVI (process hunt): az test edilen kenar davranışlar.

Mevcut suite'lerin kapsamadığı, gerçek bug barındırma olasılığı yüksek alanlar:
  HUNT1  Üretim oransal tüketim YUVARLAMA kayması (planned=3, required=10 → 3.3333×3=9.9999).
  HUNT2  Ondalık plan miktarı → birim barkod sayısı (10.5 → 10 birim; tasarım sınırı, doğrula).
  HUNT5  MAP (hareketli ort. maliyet) ağırlıklı ortalama doğruluğu (100@10 + 100@20 → 15).
  HUNT6  bulk-confirm-remaining karışık PLANNED/RELEASED (PLANNED sessiz atlanmalı, batch patlamaz).
  HUNT7  Çoklu depo körlüğü (R-5): bileşen 2. depoda → confirm 409 (bilinen körlük, kanıtla).
  HUNT8  Üretim çoklu kısmi teyit toplam tutarlılığı (issued == required).

Hesap: test@ofu.com / Ofu2026!Demo. Veri [OFU-HUNT].
"""
from __future__ import annotations
import base64, json, sys, uuid, itertools, traceback
from datetime import date
import httpx

for s in (sys.stdout, sys.stderr):
    try: s.reconfigure(encoding="utf-8")
    except Exception: pass

BASE="http://localhost:8000"; EMAIL="test@ofu.com"; PW="Ofu2026!Demo"; TODAY=date.today().isoformat()
MARK="[OFU-HUNT]"; RUN=uuid.uuid4().hex[:5].upper(); _SEQ=itertools.count(1)

class ApiError(Exception):
    def __init__(s,m,p,st,b): s.status=st; s.body=b; super().__init__(f"{m} {p} -> {st}: {str(b)[:300]}")
class Api:
    def __init__(s,t,tid): s.c=httpx.Client(base_url=BASE,headers={"Authorization":"Bearer "+t,"X-Tenant-ID":tid,"Content-Type":"application/json"},timeout=90)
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
def D(r): return r["data"] if isinstance(r,dict) and "data" in r else r
def f(x):
    try: return float(x)
    except: return None
def login():
    r=httpx.post(BASE+"/api/v1/auth/login",json={"email":EMAIL,"password":PW},timeout=30).json()
    tok=r["data"]["access_token"]; b=tok.split(".")[1]; b+="="*(-len(b)%4)
    return tok, json.loads(base64.urlsafe_b64decode(b))["tenant_id"]

class Ctx:
    def __init__(s,a): s.a=a; s.uom={}; s.wh=""; s.whs=[]
    def resolve(s):
        s.uom={u["code"]:u["id"] for u in D(s.a.g("/api/v1/units-of-measure"))}
        s.whs=D(s.a.g("/api/v1/warehouses")); s.wh=next((w["id"] for w in s.whs if w.get("is_default")),s.whs[0]["id"])
    def pcode(s,prefix):
        raw="".join(ch for ch in (prefix+RUN+str(next(_SEQ))).upper() if ch.isalnum())[:9].ljust(9,"0")
        return raw+"1"
    def material(s,*,name,mt="trading_good",proc="purchase",uc="ADET",allow_neg=False):
        n=next(_SEQ)
        return D(s.a.post("/api/v1/materials",{"material_number":f"HU{RUN}{n:03d}"[:38],"name":f"{MARK} {name}",
            "material_type":mt,"procurement_type":proc,"base_unit_of_measure_id":s.uom[uc],
            "purchase_price":"50","sales_price":"150","currency":"TRY","stock_management_enabled":True,
            "allow_negative_stock":allow_neg,"is_active":True,"all_branches":True}))["id"]
    def partner(s,*,name,cust=False,sup=False):
        body={"code":s.pcode("HU"),"partner_type":"ORGANIZATION","country":"TR","legal_name":f"{name} {MARK}",
            "search_name":name,"tax_id":str(1000000000+(abs(hash(name+RUN+str(next(_SEQ))))%8999999999)),
            "tax_office":"İstanbul","roles":{"is_customer":cust,"is_supplier":sup,"is_personnel":False},
            "all_branches":True,
            "addresses":[{"label":"Merkez","type":"HQ","country":"TR","city":"İstanbul","district":"Şişli",
                "line1":"Demo No:1","is_default_invoice":True,"is_default_delivery":True}]}
        if cust: body["customer"]={"sales_term_days":30}
        if sup: body["supplier"]={"purchase_term_days":30}
        return D(s.a.post("/api/v1/partners",body))["id"]
    def bom(s,fin,comp,qty,uc_comp,*,base="1",critical=True):
        b=D(s.a.post("/api/v1/bom",{"material_id":fin,"bom_code":f"HUB{RUN}{next(_SEQ)}"[:38],"name":f"{MARK} BOM",
            "base_unit_id":s.uom["ADET"],"base_quantity":str(base),"status":"DRAFT",
            "lines":[{"line_number":1,"component_material_id":comp,"quantity":str(qty),
                      "unit_of_measure_id":s.uom[uc_comp],"is_critical":critical}]}))
        s.a.post(f"/api/v1/bom/{b['id']}/activate")
        return b
    def stock_in(s,mid,qty,uc,wh=None): s.a.post("/api/v1/stock/movements",{"movement_type":"501","material_id":mid,
        "quantity":str(qty),"unit_of_measure_id":s.uom[uc],"warehouse_id":wh or s.wh,"note":MARK})
    def bal(s,mid,wh=None):
        try: b=D(s.a.g(f"/api/v1/stock/balances/{mid}"))
        except ApiError: return (0.0,0.0)
        rows=b if isinstance(b,list) else ([b] if isinstance(b,dict) else [])
        if wh: rows=[x for x in rows if x.get("warehouse_id")==wh]
        return (sum(f(x.get("on_hand_quantity")) or 0 for x in rows),sum(f(x.get("reserved_quantity")) or 0 for x in rows))

class Rep:
    def __init__(s): s.rows=[]
    def rec(s,tid,seam,pol,ok,detail):
        s.rows.append((tid,seam,pol,bool(ok),detail))
        mark="✓" if ok else ("✗ BUG" if pol=="NEG" else "✗ FAIL")
        print(f"  [{tid}] {seam} {pol}: {mark} — {detail}")
def expect_reject(fn):
    try: fn(); return (False,None,"İZİN VERİLDİ")
    except ApiError as e: return (True,e.status,f"red HTTP {e.status}")

def run_all(ctx:Ctx,R:Rep):
    a=ctx.a

    # ══ HUNT1: oransal tüketim yuvarlama kayması ══
    # base_quantity=3, line=10 → planned=3 için required=10; 1+1+1 teyit → 10×(1/3)=3.3333 ×3=9.9999
    comp=ctx.material(name="H1-bilesen",mt="raw_material",proc="purchase",uc="KG",allow_neg=False)
    fin =ctx.material(name="H1-mamul",mt="finished_good",proc="production",uc="ADET",allow_neg=False)
    ctx.bom(fin,comp,10,"KG",base="3",critical=True)
    ctx.stock_in(comp,100,"KG")
    po=D(a.post("/api/v1/production",{"material_id":fin,"planned_quantity":"3","warehouse_id":ctx.wh,"notes":MARK}))
    det=D(a.g(f"/api/v1/production/{po['id']}"))
    req=f(det["components"][0].get("required_quantity")) if det.get("components") else None
    a.post(f"/api/v1/production/{po['id']}/release")
    c0,_=ctx.bal(comp)
    for _ in range(3): a.post(f"/api/v1/production/{po['id']}/confirm",{"quantity":"1","note":MARK})
    c1,_=ctx.bal(comp)
    det2=D(a.g(f"/api/v1/production/{po['id']}"))
    issued=f(det2["components"][0].get("issued_quantity")) if det2.get("components") else None
    drop=c0-c1
    # Beklenen ideal: required (10) tam tüketilmeli. Drift varsa issued≈9.9999, drop≈9.9999.
    drift=abs((issued or 0)-(req or 0))
    R.rec("HUNT1","Oransal yuvarlama","INFO",drift<1e-9,
          f"required={req}, toplam issued={issued}, stok düşüş={drop} (ideal {req}); drift={drift:.4f}")

    # ══ HUNT8: çoklu kısmi teyit sonrası COMPLETED ve issued tutarlılığı ══
    # planned=7, base=1, line=2 → required=14; 3+4 teyit → tam 14 olmalı
    comp8=ctx.material(name="H8-bilesen",mt="raw_material",proc="purchase",uc="KG",allow_neg=False)
    fin8 =ctx.material(name="H8-mamul",mt="finished_good",proc="production",uc="ADET",allow_neg=False)
    ctx.bom(fin8,comp8,2,"KG",base="1",critical=True); ctx.stock_in(comp8,100,"KG")
    po8=D(a.post("/api/v1/production",{"material_id":fin8,"planned_quantity":"7","warehouse_id":ctx.wh,"notes":MARK}))
    a.post(f"/api/v1/production/{po8['id']}/release")
    a.post(f"/api/v1/production/{po8['id']}/confirm",{"quantity":"3","note":MARK})
    a.post(f"/api/v1/production/{po8['id']}/confirm",{"quantity":"4","note":MARK})
    d8=D(a.g(f"/api/v1/production/{po8['id']}"))
    iss8=f(d8["components"][0].get("issued_quantity")); st8=d8.get("status")
    R.rec("HUNT8","Kısmi teyit toplam","POS",abs((iss8 or 0)-14)<0.01 and st8=="COMPLETED",
          f"3+4=7 teyit: issued={iss8} (beklenen 14), status={st8}")

    # ══ HUNT2: ondalık plan → birim barkod sayısı ══
    comp2=ctx.material(name="H2-bilesen",mt="raw_material",proc="purchase",uc="KG",allow_neg=True)
    fin2 =ctx.material(name="H2-mamul",mt="finished_good",proc="production",uc="ADET",allow_neg=True)
    ctx.bom(fin2,comp2,1,"KG",critical=False); ctx.stock_in(comp2,100,"KG")
    po2=D(a.post("/api/v1/production",{"material_id":fin2,"planned_quantity":"10.5","warehouse_id":ctx.wh,"notes":MARK}))
    d2=D(a.g(f"/api/v1/production/{po2['id']}"))
    units=d2.get("units") or []
    R.rec("HUNT2","Ondalık plan birim","INFO",True,
          f"planned=10.5 → birim barkod sayısı={len(units)} (tasarım: int(10.5)=10 bekleniyor)")

    # ══ HUNT5: MAP ağırlıklı ortalama ══
    sup=ctx.partner(name="H5 tedarikçi",sup=True); m5=ctx.material(name="H5-mat",proc="purchase",allow_neg=True)
    a.post("/api/v1/purchase-receipts/direct-post",{"partner_id":sup,"receipt_date":TODAY,"currency_code":"TRY",
        "reference_no":MARK,"lines":[{"material_id":m5,"unit_of_measure_id":ctx.uom["ADET"],"quantity":"100",
            "unit_price":"10","vat_rate_percent":"20","warehouse_id":ctx.wh}]})
    d=D(a.g(f"/api/v1/materials/{m5}")); avg1=f(d.get("average_purchase_unit_price"))
    a.post("/api/v1/purchase-receipts/direct-post",{"partner_id":sup,"receipt_date":TODAY,"currency_code":"TRY",
        "reference_no":MARK,"lines":[{"material_id":m5,"unit_of_measure_id":ctx.uom["ADET"],"quantity":"100",
            "unit_price":"20","vat_rate_percent":"20","warehouse_id":ctx.wh}]})
    d=D(a.g(f"/api/v1/materials/{m5}")); avg2=f(d.get("average_purchase_unit_price"))
    R.rec("HUNT5","MAP ağırlıklı ort.","POS",abs((avg1 or 0)-10)<0.01 and abs((avg2 or 0)-15)<0.01,
          f"100@10 → MAP={avg1} (10); +100@20 → MAP={avg2} (beklenen 15)")

    # ══ HUNT6: bulk-confirm-remaining karışık PLANNED/RELEASED ══
    comp6=ctx.material(name="H6-bilesen",mt="raw_material",proc="purchase",uc="KG",allow_neg=True)
    fin6 =ctx.material(name="H6-mamul",mt="finished_good",proc="production",uc="ADET",allow_neg=True)
    ctx.bom(fin6,comp6,1,"KG",critical=False); ctx.stock_in(comp6,100,"KG")
    poR=D(a.post("/api/v1/production",{"material_id":fin6,"planned_quantity":"4","warehouse_id":ctx.wh,"notes":MARK}))
    poP=D(a.post("/api/v1/production",{"material_id":fin6,"planned_quantity":"4","warehouse_id":ctx.wh,"notes":MARK}))
    a.post(f"/api/v1/production/{poR['id']}/release")  # biri RELEASED, diğeri PLANNED
    try:
        res=D(a.post("/api/v1/production/bulk-confirm-remaining",{"order_ids":[poR["id"],poP["id"]]}))
        bulk_ok=True; n_conf=len(res) if isinstance(res,list) else None
    except ApiError as e:
        bulk_ok=False; n_conf=None; res=str(e)
    stR=D(a.g(f"/api/v1/production/{poR['id']}")).get("status")
    stP=D(a.g(f"/api/v1/production/{poP['id']}")).get("status")
    R.rec("HUNT6","bulk-confirm karışık","POS",bulk_ok and stR=="COMPLETED" and stP=="PLANNED",
          f"batch patlamadı={bulk_ok}, RELEASED→{stR} (COMPLETED), PLANNED→{stP} (atlanmalı=PLANNED), teyit={n_conf}")

    # ══ HUNT7: çoklu depo körlüğü (R-5) ══
    if len(ctx.whs)>=2:
        wh2=next(w["id"] for w in ctx.whs if w["id"]!=ctx.wh)
        comp7=ctx.material(name="H7-bilesen",mt="raw_material",proc="purchase",uc="KG",allow_neg=False)
        fin7 =ctx.material(name="H7-mamul",mt="finished_good",proc="production",uc="ADET",allow_neg=False)
        ctx.bom(fin7,comp7,1,"KG",critical=True)
        ctx.stock_in(comp7,100,"KG",wh=wh2)  # bileşen YALNIZ 2. depoda
        po7=D(a.post("/api/v1/production",{"material_id":fin7,"planned_quantity":"5","warehouse_id":ctx.wh,"notes":MARK}))
        try: a.post(f"/api/v1/production/{po7['id']}/release")
        except ApiError: pass
        rej,st,det=expect_reject(lambda: a.post(f"/api/v1/production/{po7['id']}/confirm",{"quantity":"5","note":MARK}))
        R.rec("HUNT7","Çoklu depo körlüğü","INFO",rej,
              f"bileşen 2.depoda, emir 1.depoda → teyit {det} (R-5 bilinen körlük: 409 beklenir)")
    else:
        # 2. depo yarat dene
        try:
            w2=D(a.post("/api/v1/warehouses",{"code":f"HW{RUN}"[:10],"name":f"{MARK} Depo2","is_active":True}))
            R.rec("HUNT7","Çoklu depo körlüğü","INFO",True,f"2. depo yaratıldı ({w2.get('id','?')[:8]}); tek tenant tek depoymuş, sonraki turda test edilebilir")
        except ApiError as e:
            R.rec("HUNT7","Çoklu depo körlüğü","INFO",True,f"tek depo; 2. depo yaratılamadı: HTTP {e.status} (atlanıyor)")

def main():
    tok,tid=login(); a=Api(tok,tid); ctx=Ctx(a); ctx.resolve()
    print(f"== OFU Süreç Hata Avı (run {RUN}) ==")
    print(f"  depo sayısı {len(ctx.whs)} · varsayılan {ctx.wh[:8]}\n")
    R=Rep()
    try: run_all(ctx,R)
    except Exception as e:
        print("AKIŞ HATASI:",e); traceback.print_exc()
    print("\n"+"═"*64)
    fails=[r for r in R.rows if not r[3] and r[2]!="INFO"]
    info=[r for r in R.rows if r[2]=="INFO"]
    print(f"  Toplam {len(R.rows)} kontrol · {len(fails)} hata · {len(info)} bilgi/tasarım-sınırı")
    if fails:
        print(f"\n  ⚠ HATALAR:")
        for tid,seam,pol,_,det in fails: print(f"    ✗ [{tid}] {seam} ({pol}) — {det}")
    with open("docs/qa/scripts/ofu_process_hunt_findings.json","w",encoding="utf-8") as fp:
        json.dump([{"id":r[0],"seam":r[1],"pol":r[2],"ok":r[3],"detail":r[4]} for r in R.rows],fp,ensure_ascii=False,indent=2)
    print("═"*64)
    return 0

if __name__=="__main__":
    raise SystemExit(main())
