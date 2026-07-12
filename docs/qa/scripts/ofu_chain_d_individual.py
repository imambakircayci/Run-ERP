#!/usr/bin/env python3
"""OFU — ZİNCİR D (reçete snapshot regresyonu) + BİREYSEL SÜREÇ durum makineleri.

  D1   Açık üretim emri varken yeni BOM revizyonu → emir snapshot'ı ETKİLENMEMELİ.
  D2   Yeni emir → yeni (etkin) reçeteyi almalı.
  IND1 BOM döngü engeli (A→B→A reddedilmeli).
  IND2 Manuel stok hareketi yalnız is_manual türleri (101 manuel girilememeli).
  IND3 Üretim durum makinesi: PLANNED iptal OK, RELEASED(teyitsiz) iptal OK, COMPLETED iptal red.
  IND4 Dinamik paket mamul → üretim akışına giremez.
  IND5 BOM yokken üretim emri açma → red.

Hesap: test@ofu.com / Ofu2026!Demo. Veri [OFU-DIND].
"""
from __future__ import annotations
import base64, json, sys, uuid, itertools, traceback
from datetime import date
import httpx

for s in (sys.stdout, sys.stderr):
    try: s.reconfigure(encoding="utf-8")
    except Exception: pass

BASE="http://localhost:8000"; EMAIL="test@ofu.com"; PW="Ofu2026!Demo"; TODAY=date.today().isoformat()
MARK="[OFU-DIND]"; RUN=uuid.uuid4().hex[:5].upper(); _SEQ=itertools.count(1)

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
    def __init__(s,a): s.a=a; s.uom={}; s.wh=""
    def resolve(s):
        s.uom={u["code"]:u["id"] for u in D(s.a.g("/api/v1/units-of-measure"))}
        whs=D(s.a.g("/api/v1/warehouses")); s.wh=next((w["id"] for w in whs if w.get("is_default")),whs[0]["id"])
    def material(s,*,name,mt="trading_good",proc="purchase",uc="ADET",allow_neg=False,bundle=None):
        n=next(_SEQ)
        body={"material_number":f"DI{RUN}{n:03d}"[:38],"name":f"{MARK} {name}",
            "material_type":mt,"procurement_type":proc,"base_unit_of_measure_id":s.uom[uc],
            "purchase_price":"50","sales_price":"150","currency":"TRY","stock_management_enabled":True,
            "allow_negative_stock":allow_neg,"is_active":True,"all_branches":True}
        if bundle: body["bundle_type"]=bundle
        return D(s.a.post("/api/v1/materials",body))["id"]
    def bom(s,fin,comp,qty,uc_comp,*,critical=False):
        b=D(s.a.post("/api/v1/bom",{"material_id":fin,"bom_code":f"DIB{RUN}{next(_SEQ)}"[:38],"name":f"{MARK} BOM",
            "base_unit_id":s.uom["ADET"],"base_quantity":"1","status":"DRAFT",
            "lines":[{"line_number":1,"component_material_id":comp,"quantity":str(qty),
                      "unit_of_measure_id":s.uom[uc_comp],"is_critical":critical}]}))
        s.a.post(f"/api/v1/bom/{b['id']}/activate")
        return b
    def stock_in(s,mid,qty,uc): s.a.post("/api/v1/stock/movements",{"movement_type":"501","material_id":mid,
        "quantity":str(qty),"unit_of_measure_id":s.uom[uc],"warehouse_id":s.wh,"note":MARK})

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

    # ══ ZİNCİR D: BOM snapshot izolasyonu ══
    comp=ctx.material(name="D-bilesen",mt="raw_material",proc="purchase",uc="KG",allow_neg=True)
    fin =ctx.material(name="D-mamul",mt="finished_good",proc="production",uc="ADET",allow_neg=True)
    ctx.bom(fin,comp,2,"KG")  # v1: 1 mamul = 2 kg
    ctx.stock_in(comp,500,"KG")
    po=D(a.post("/api/v1/production",{"material_id":fin,"planned_quantity":"10","warehouse_id":ctx.wh,"notes":MARK}))
    a.post(f"/api/v1/production/{po['id']}/release")
    req_v1=f(D(a.g(f"/api/v1/production/{po['id']}"))["components"][0]["required_quantity"])  # 10×2=20
    # Yeni reçete (v2: 1 mamul = 5 kg) — etkin BOM değişir
    ctx.bom(fin,comp,5,"KG")
    req_after=f(D(a.g(f"/api/v1/production/{po['id']}"))["components"][0]["required_quantity"])
    R.rec("D1","BOM snapshot izolasyon","POS",abs(req_v1-20)<0.01 and abs(req_after-20)<0.01,
          f"açık emir bileşen ihtiyacı v2 sonrası {req_v1}→{req_after} (20 kalmalı, snapshot)")
    # D2: yeni emir v2 almalı (10×5=50)
    po2=D(a.post("/api/v1/production",{"material_id":fin,"planned_quantity":"10","warehouse_id":ctx.wh,"notes":MARK}))
    req_new=f(D(a.g(f"/api/v1/production/{po2['id']}"))["components"][0]["required_quantity"])
    R.rec("D2","Yeni emir yeni reçete","POS",abs(req_new-50)<0.01,
          f"v2 sonrası yeni emir bileşen ihtiyacı {req_new} (beklenen 50)")

    # ══ IND1: BOM döngü engeli ══
    A=ctx.material(name="cycle-A",mt="finished_good",proc="production",uc="ADET",allow_neg=True)
    B=ctx.material(name="cycle-B",mt="finished_good",proc="production",uc="ADET",allow_neg=True)
    ctx.bom(A,B,1,"ADET")  # A, B'den yapılır
    rej,st,det=expect_reject(lambda: ctx.bom(B,A,1,"ADET"))  # B, A'dan → döngü
    R.rec("IND1","BOM döngü engeli","NEG",rej,f"A→B→A döngüsü: {det}")

    # ══ IND2: manuel stok hareketi yalnız is_manual ══
    m=ctx.material(name="manual-mat",allow_neg=True)
    rej,st,det=expect_reject(lambda: a.post("/api/v1/stock/movements",{"movement_type":"101","material_id":m,
        "quantity":"10","unit_of_measure_id":ctx.uom["ADET"],"warehouse_id":ctx.wh,"note":MARK}))
    R.rec("IND2","Manuel hareket kapısı","NEG",rej,f"101 manuel giriş (yalnız süreç üretir): {det}")

    # ══ IND3: üretim durum makinesi iptal kuralları ══
    compc=ctx.material(name="IND3-bilesen",mt="raw_material",proc="purchase",uc="KG",allow_neg=True)
    finc =ctx.material(name="IND3-mamul",mt="finished_good",proc="production",uc="ADET",allow_neg=True)
    ctx.bom(finc,compc,1,"KG"); ctx.stock_in(compc,100,"KG")
    # PLANNED iptal OK
    p1=D(a.post("/api/v1/production",{"material_id":finc,"planned_quantity":"5","warehouse_id":ctx.wh,"notes":MARK}))
    try: a.post(f"/api/v1/production/{p1['id']}/cancel"); ok_planned=D(a.g(f"/api/v1/production/{p1['id']}")).get("status")=="CANCELLED"
    except ApiError as e: ok_planned=False
    # RELEASED (teyitsiz) iptal OK
    p2=D(a.post("/api/v1/production",{"material_id":finc,"planned_quantity":"5","warehouse_id":ctx.wh,"notes":MARK}))
    a.post(f"/api/v1/production/{p2['id']}/release")
    try: a.post(f"/api/v1/production/{p2['id']}/cancel"); ok_released=D(a.g(f"/api/v1/production/{p2['id']}")).get("status")=="CANCELLED"
    except ApiError: ok_released=False
    # COMPLETED iptal RED
    p3=D(a.post("/api/v1/production",{"material_id":finc,"planned_quantity":"5","warehouse_id":ctx.wh,"notes":MARK}))
    a.post(f"/api/v1/production/{p3['id']}/release"); a.post(f"/api/v1/production/{p3['id']}/confirm",{"quantity":"5","note":MARK})
    rej,st,det=expect_reject(lambda: a.post(f"/api/v1/production/{p3['id']}/cancel"))
    R.rec("IND3","Üretim iptal durum makinesi","POS",ok_planned and ok_released and rej,
          f"PLANNED iptal={ok_planned}, RELEASED iptal={ok_released}, COMPLETED iptal red={rej}")

    # ══ IND4: dinamik paket mamul üretime giremez ══
    dyn=ctx.material(name="dyn-bundle",mt="finished_good",proc="production",uc="ADET",allow_neg=True,bundle="DYNAMIC")
    compd=ctx.material(name="IND4-bilesen",mt="raw_material",proc="purchase",uc="KG",allow_neg=True)
    try:
        ctx.bom(dyn,compd,1,"KG")
        rej,st,det=expect_reject(lambda: a.post("/api/v1/production",{"material_id":dyn,"planned_quantity":"5","warehouse_id":ctx.wh,"notes":MARK}))
        R.rec("IND4","Dinamik paket üretim","NEG",rej,f"DYNAMIC bundle mamul üretim emri: {det}")
    except ApiError as e:
        R.rec("IND4","Dinamik paket üretim","NEG",True,f"DYNAMIC mamule BOM dahi reddedildi: HTTP {e.status}")

    # ══ IND5: BOM yokken üretim emri ══
    nobom=ctx.material(name="nobom-mamul",mt="finished_good",proc="production",uc="ADET",allow_neg=True)
    rej,st,det=expect_reject(lambda: a.post("/api/v1/production",{"material_id":nobom,"planned_quantity":"5","warehouse_id":ctx.wh,"notes":MARK}))
    R.rec("IND5","BOM yok üretim","NEG",rej,f"etkin BOM olmadan üretim emri: {det}")

def main():
    tok,tid=login(); a=Api(tok,tid); ctx=Ctx(a); ctx.resolve()
    print(f"== OFU Zincir D + Bireysel Süreç (run {RUN}) ==\n")
    R=Rep()
    try: run_all(ctx,R)
    except Exception as e:
        print("AKIŞ HATASI:",e); traceback.print_exc()
    print("\n"+"═"*64)
    fails=[r for r in R.rows if not r[3]]
    print(f"  Toplam {len(R.rows)} kontrol · {len(fails)} hata")
    if fails:
        print("\n  ⚠ HATALAR:")
        for tid,seam,pol,_,det in fails: print(f"    ✗ [{tid}] {seam} ({pol}) — {det}")
    else: print("  ✓ TÜMÜ GEÇTİ")
    with open("docs/qa/scripts/ofu_chain_d_findings.json","w",encoding="utf-8") as fp:
        json.dump([{"id":r[0],"seam":r[1],"pol":r[2],"ok":r[3],"detail":r[4]} for r in R.rows],fp,ensure_ascii=False,indent=2)
    print("═"*64)
    return 0

if __name__=="__main__":
    raise SystemExit(main())
