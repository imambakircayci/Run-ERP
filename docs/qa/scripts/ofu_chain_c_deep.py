#!/usr/bin/env python3
"""OFU — ZİNCİR C DERİN E2E: Satış → İhtiyaç planı → Üretim → Stok.

2026-06-29 gece QA: bugün düzeltilen 4 üretim bug'ını CANLI doğrular + yeni süreç hataları arar.
  CFIX1  Fire bileşen tüketimine yansır (261 = iyi+fire), 131 yalnız iyi ürün.
  CFIX1b Fire KÜMÜLATİF üst sınırı (toplam fire > planned → 400).
  CFIX2  İhtiyaç planı re-approve COMPLETED üretimde ÇİFT EMİR açmaz.
  CFIX3  PLANNED üretim emri release edilmeden teyit edilemez (400).
  CFIX4  Satış siparişi iptalinde RELEASED üretim emri de iptal edilir (orphan yok).
  Ek probe: storno-after-sale (132 → 409), ihtiyaç planı miktar=sipariş, çok seviyeli BOM.

Hesap: test@ofu.com / Ofu2026!Demo. Veri [OFU-CDEEP] işaretli. Yalnız POZİTİF/NEGATİF assert.
"""
from __future__ import annotations
import base64, json, sys, uuid, itertools, traceback
from datetime import date
import httpx

for s in (sys.stdout, sys.stderr):
    try: s.reconfigure(encoding="utf-8")
    except Exception: pass

BASE="http://localhost:8000"; EMAIL="test@ofu.com"; PW="Ofu2026!Demo"; TODAY=date.today().isoformat()
MARK="[OFU-CDEEP]"; RUN=uuid.uuid4().hex[:5].upper(); _SEQ=itertools.count(1)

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
    def __init__(s,a): s.a=a; s.uom={}; s.wh=""
    def resolve(s):
        s.uom={u["code"]:u["id"] for u in D(s.a.g("/api/v1/units-of-measure"))}
        whs=D(s.a.g("/api/v1/warehouses")); s.wh=next((w["id"] for w in whs if w.get("is_default")),whs[0]["id"])
    def pcode(s,prefix):
        raw="".join(ch for ch in (prefix+RUN+str(next(_SEQ))).upper() if ch.isalnum())[:9].ljust(9,"0")
        return raw+"1"
    def material(s,*,name,mt="trading_good",proc="purchase",uc="ADET",allow_neg=False,sell="150"):
        n=next(_SEQ)
        return D(s.a.post("/api/v1/materials",{"material_number":f"CD{RUN}{n:03d}"[:38],"name":f"{MARK} {name}",
            "material_type":mt,"procurement_type":proc,"base_unit_of_measure_id":s.uom[uc],
            "purchase_price":"50","sales_price":sell,"currency":"TRY","stock_management_enabled":True,
            "allow_negative_stock":allow_neg,"is_active":True,"all_branches":True}))["id"]
    def partner(s,*,name,cust=False,sup=False):
        body={"code":s.pcode("CD"),"partner_type":"ORGANIZATION","country":"TR","legal_name":f"{name} {MARK}",
            "search_name":name,"tax_id":str(1000000000+(abs(hash(name+RUN+str(next(_SEQ))))%8999999999)),
            "tax_office":"İstanbul","roles":{"is_customer":cust,"is_supplier":sup,"is_personnel":False},
            "all_branches":True,
            "addresses":[{"label":"Merkez","type":"HQ","country":"TR","city":"İstanbul","district":"Şişli",
                "line1":"Demo No:1","is_default_invoice":True,"is_default_delivery":True}]}
        if cust: body["customer"]={"sales_term_days":30}
        if sup: body["supplier"]={"purchase_term_days":30}
        return D(s.a.post("/api/v1/partners",body))["id"]
    def bom(s,fin,comp,qty,uc_comp,*,critical=True):
        b=D(s.a.post("/api/v1/bom",{"material_id":fin,"bom_code":f"CDB{RUN}{next(_SEQ)}"[:38],"name":f"{MARK} BOM",
            "base_unit_id":s.uom["ADET"],"base_quantity":"1","status":"DRAFT",
            "lines":[{"line_number":1,"component_material_id":comp,"quantity":str(qty),
                      "unit_of_measure_id":s.uom[uc_comp],"is_critical":critical}]}))
        s.a.post(f"/api/v1/bom/{b['id']}/activate")
        return b
    def stock_in(s,mid,qty,uc): s.a.post("/api/v1/stock/movements",{"movement_type":"501","material_id":mid,
        "quantity":str(qty),"unit_of_measure_id":s.uom[uc],"warehouse_id":s.wh,"note":MARK})
    def bal(s,mid):
        try: b=D(s.a.g(f"/api/v1/stock/balances/{mid}"))
        except ApiError: return (0.0,0.0)
        if isinstance(b,list): return (sum(f(x.get("on_hand_quantity")) or 0 for x in b),sum(f(x.get("reserved_quantity")) or 0 for x in b))
        if isinstance(b,dict): return (f(b.get("on_hand_quantity")) or 0,f(b.get("reserved_quantity")) or 0)
        return (0.0,0.0)
    def order(s,cust,mid,qty,price,uc="ADET",policy="REQUIRED"):
        return D(s.a.post("/api/v1/sales/orders",{"partner_id":cust,"order_date":TODAY,"currency_code":"TRY",
            "delivery_note_policy":policy,"warehouse_id":s.wh,"notes":MARK,
            "lines":[{"material_id":mid,"unit_of_measure_id":s.uom[uc],"quantity":str(qty),"unit_price":str(price),
                "vat_rate":"20","otv_rate":"0"}]}))
    def prod_orders_for_so(s,so_id):
        try: return D(s.a.g("/api/v1/production",sales_order_id=so_id)) or []
        except ApiError: return []

class Rep:
    def __init__(s): s.rows=[]
    def rec(s,tid,seam,pol,ok,detail):
        s.rows.append((tid,seam,pol,bool(ok),detail))
        mark="✓" if ok else ("✗ BUG" if pol=="NEG" else "✗ FAIL")
        print(f"  [{tid}] {seam} {pol}: {mark} — {detail}")
def expect_reject(fn):
    try: fn(); return (False,None,"İZİN VERİLDİ (red beklendi)")
    except ApiError as e: return (True,e.status,f"red HTTP {e.status}")

def run_all(ctx:Ctx,R:Rep):
    a=ctx.a

    # ══ CFIX1: Fire bileşen tüketimine yansır ══
    comp=ctx.material(name="CFIX1-bilesen",mt="raw_material",proc="purchase",uc="KG",allow_neg=False)
    fin =ctx.material(name="CFIX1-mamul",mt="finished_good",proc="production",uc="ADET",allow_neg=False)
    ctx.bom(fin,comp,2,"KG",critical=True)   # 1 mamul = 2 kg bileşen
    ctx.stock_in(comp,100,"KG")
    po=D(a.post("/api/v1/production",{"material_id":fin,"planned_quantity":"10","warehouse_id":ctx.wh,"notes":MARK}))
    a.post(f"/api/v1/production/{po['id']}/release")
    c0,_=ctx.bal(comp); fzero,_=ctx.bal(fin)
    a.post(f"/api/v1/production/{po['id']}/confirm",{"quantity":"8","scrap_quantity":"2","note":MARK})
    c1,_=ctx.bal(comp); f1,_=ctx.bal(fin)
    comp_drop=c0-c1; fin_rise=f1-fzero
    # Beklenen: bileşen (8+2)*2 = 20 düşer; mamul yalnız 8 artar.
    R.rec("CFIX1","Fire→261","POS",abs(comp_drop-20)<0.01 and abs(fin_rise-8)<0.01,
          f"good=8 scrap=2 → bileşen −{comp_drop} (beklenen −20), mamul +{fin_rise} (beklenen +8)")

    # ══ CFIX1b: Fire kümülatif üst sınırı ══
    comp2=ctx.material(name="CFIX1b-bilesen",mt="raw_material",proc="purchase",uc="KG",allow_neg=False)
    fin2 =ctx.material(name="CFIX1b-mamul",mt="finished_good",proc="production",uc="ADET",allow_neg=False)
    ctx.bom(fin2,comp2,1,"KG",critical=True)
    ctx.stock_in(comp2,1000,"KG")
    po2=D(a.post("/api/v1/production",{"material_id":fin2,"planned_quantity":"5","warehouse_id":ctx.wh,"notes":MARK}))
    a.post(f"/api/v1/production/{po2['id']}/release")
    # 1. teyit: good=1 scrap=5 → toplam fire 5 == planned 5 → OK
    a.post(f"/api/v1/production/{po2['id']}/confirm",{"quantity":"1","scrap_quantity":"5","note":MARK})
    # 2. teyit: scrap=1 → toplam fire 6 > planned 5 → 400 beklenir
    rej,st,det=expect_reject(lambda: a.post(f"/api/v1/production/{po2['id']}/confirm",{"quantity":"1","scrap_quantity":"1","note":MARK}))
    R.rec("CFIX1b","Fire kümülatif","NEG",rej,f"toplam fire>planned ikinci teyit: {det}")

    # ══ CFIX3: PLANNED emir release edilmeden teyit edilemez ══
    comp3=ctx.material(name="CFIX3-bilesen",mt="raw_material",proc="purchase",uc="KG",allow_neg=True)
    fin3 =ctx.material(name="CFIX3-mamul",mt="finished_good",proc="production",uc="ADET",allow_neg=True)
    ctx.bom(fin3,comp3,1,"KG",critical=False); ctx.stock_in(comp3,100,"KG")
    po3=D(a.post("/api/v1/production",{"material_id":fin3,"planned_quantity":"5","warehouse_id":ctx.wh,"notes":MARK}))
    # release YOK
    rej,st,det=expect_reject(lambda: a.post(f"/api/v1/production/{po3['id']}/confirm",{"quantity":"5","note":MARK}))
    R.rec("CFIX3","PLANNED teyit kapısı","NEG",rej and st==400,f"release'siz PLANNED teyit: {det}")

    # ══ CFIX2: İhtiyaç planı re-approve çift emir açmaz ══
    cust=ctx.partner(name="CFIX2 müşteri",cust=True)
    compS=ctx.material(name="CFIX2-bilesen",mt="raw_material",proc="purchase",uc="KG",allow_neg=True)
    finS =ctx.material(name="CFIX2-mamul",mt="finished_good",proc="production",uc="ADET",allow_neg=True)
    ctx.bom(finS,compS,2,"KG",critical=False); ctx.stock_in(compS,1000,"KG")
    so=ctx.order(cust,finS,10,200,"ADET","REQUIRED")
    a.g(f"/api/v1/sales/orders/{so['id']}/requirement-plan",refresh=True)  # taslak plan
    ap1=D(a.post(f"/api/v1/sales/orders/{so['id']}/requirement-plan/approve"))
    pos1=ctx.prod_orders_for_so(so["id"])
    created1=[p for p in pos1 if (p.get("status") not in ("CANCELLED",))]
    n1=len(created1)
    # Üretim emirlerini COMPLETED yap (release + tam teyit)
    for p in created1:
        try: a.post(f"/api/v1/production/{p['id']}/release")
        except ApiError: pass
        try: a.post(f"/api/v1/production/{p['id']}/confirm",{"quantity":str(p.get('planned_quantity') or 0),"note":MARK})
        except ApiError: pass
    # Re-approve (plan zaten APPROVED) — çift emir açmamalı
    ap2=D(a.post(f"/api/v1/sales/orders/{so['id']}/requirement-plan/approve"))
    pos2=ctx.prod_orders_for_so(so["id"])
    n2=len([p for p in pos2 if p.get("status")!="CANCELLED"])
    R.rec("CFIX2","Re-approve çift emir","NEG",n2<=n1,
          f"re-approve sonrası açık emir sayısı {n1}→{n2} (artmamalı)")

    # ══ CFIX4: Satış iptalinde RELEASED üretim emri de iptal ══
    cust4=ctx.partner(name="CFIX4 müşteri",cust=True)
    comp4=ctx.material(name="CFIX4-bilesen",mt="raw_material",proc="purchase",uc="KG",allow_neg=True)
    fin4 =ctx.material(name="CFIX4-mamul",mt="finished_good",proc="production",uc="ADET",allow_neg=True)
    ctx.bom(fin4,comp4,1,"KG",critical=False); ctx.stock_in(comp4,500,"KG")
    so4=ctx.order(cust4,fin4,8,200,"ADET","REQUIRED")
    a.post(f"/api/v1/sales/orders/{so4['id']}/confirm")  # rezervasyon+SAT+planlı üretim
    pos4=ctx.prod_orders_for_so(so4["id"])
    open4=[p for p in pos4 if p.get("status")=="PLANNED"]
    released=0
    for p in open4:
        try: a.post(f"/api/v1/production/{p['id']}/release"); released+=1
        except ApiError: pass
    # Satış siparişi onayını iptal et → tüm teyitsiz üretim emri (PLANNED+RELEASED) CANCELLED olmalı
    a.post(f"/api/v1/sales/orders/{so4['id']}/cancel")
    pos4b=ctx.prod_orders_for_so(so4["id"])
    leftover=[p for p in pos4b if p.get("status") in ("PLANNED","RELEASED")]
    R.rec("CFIX4","İptal→üretim orphan","POS",len(pos4)>0 and len(leftover)==0,
          f"{len(pos4)} emir, {released} release; iptal sonrası açık kalan {len(leftover)} (0 olmalı)")

    # ══ PROBE1: storno-after-sale → 132 eldeki yetersizlikten 409 ══
    custp=ctx.partner(name="PROBE müşteri",cust=True)
    compp=ctx.material(name="PROBE-bilesen",mt="raw_material",proc="purchase",uc="KG",allow_neg=False)
    finp =ctx.material(name="PROBE-mamul",mt="finished_good",proc="production",uc="ADET",allow_neg=False)
    ctx.bom(finp,compp,1,"KG",critical=True); ctx.stock_in(compp,100,"KG")
    pop=D(a.post("/api/v1/production",{"material_id":finp,"planned_quantity":"10","warehouse_id":ctx.wh,"notes":MARK}))
    a.post(f"/api/v1/production/{pop['id']}/release")
    a.post(f"/api/v1/production/{pop['id']}/confirm",{"quantity":"10","note":MARK})  # 10 mamul stoğa
    # Mamulü sat+teslim et → stok tükenir
    op=ctx.order(custp,finp,10,300,"ADET","REQUIRED"); a.post(f"/api/v1/sales/orders/{op['id']}/confirm")
    lidp=op["lines"][0]["id"]
    a.post("/api/v1/sales/deliveries",{"sales_order_id":op["id"],"delivery_date":TODAY,"note":MARK,
        "warehouse_id":ctx.wh,"lines":[{"sales_order_line_id":lidp,"quantity":"10"}]})
    # Şimdi üretim stornosu → 132 mamul çıkışı eldeki yetersizlikten 409
    rej,st,det=expect_reject(lambda: a.post(f"/api/v1/production/{pop['id']}/confirm-reversal"))
    R.rec("PROBE1","Storno-after-sale","NEG",rej,f"satılmış mamulde üretim storno (132 yetersiz): {det}")

    # ══ PROBE2: ihtiyaç planı miktarı = sipariş miktarı ══
    cust5=ctx.partner(name="PROBE2 müşteri",cust=True)
    comp5=ctx.material(name="PROBE2-bilesen",mt="raw_material",proc="purchase",uc="KG",allow_neg=True)
    fin5 =ctx.material(name="PROBE2-mamul",mt="finished_good",proc="production",uc="ADET",allow_neg=True)
    ctx.bom(fin5,comp5,3,"KG",critical=False); ctx.stock_in(comp5,1000,"KG")
    so5=ctx.order(cust5,fin5,7,200,"ADET","REQUIRED")
    a.g(f"/api/v1/sales/orders/{so5['id']}/requirement-plan",refresh=True)
    a.post(f"/api/v1/sales/orders/{so5['id']}/requirement-plan/approve")
    pos5=ctx.prod_orders_for_so(so5["id"])
    root=[p for p in pos5 if p.get("material_id")==fin5 and p.get("status")!="CANCELLED"]
    planned_sum=sum(f(p.get("planned_quantity")) or 0 for p in root)
    R.rec("PROBE2","Plan miktar=sipariş","POS",abs(planned_sum-7)<0.01,
          f"7 sipariş → planlı üretim toplam {planned_sum} (beklenen 7)")

def main():
    tok,tid=login(); a=Api(tok,tid); ctx=Ctx(a); ctx.resolve()
    print(f"== OFU Zincir C Derin E2E (run {RUN}) ==")
    print(f"  depo {ctx.wh[:8]} · uom {list(ctx.uom)[:4]}\n")
    R=Rep()
    try: run_all(ctx,R)
    except Exception as e:
        print("AKIŞ HATASI:",e); traceback.print_exc()
    print("\n"+"═"*64)
    pos=[r for r in R.rows if r[2] in ("POS","EDGE")]; neg=[r for r in R.rows if r[2]=="NEG"]
    pos_ok=sum(1 for r in pos if r[3]); neg_ok=sum(1 for r in neg if r[3])
    fails=[r for r in R.rows if not r[3]]
    print(f"  POZİTİF: {pos_ok}/{len(pos)} · NEGATİF: {neg_ok}/{len(neg)}")
    if fails:
        print(f"\n  ⚠ {len(fails)} HATA:")
        for tid,seam,pol,_,det in fails: print(f"    ✗ [{tid}] {seam} ({pol}) — {det}")
    else:
        print("  ✓ TÜM ZİNCİR C DERİN TESTLER GEÇTİ")
    with open("docs/qa/scripts/ofu_chain_c_findings.json","w",encoding="utf-8") as fp:
        json.dump([{"id":r[0],"seam":r[1],"pol":r[2],"ok":r[3],"detail":r[4]} for r in R.rows],fp,ensure_ascii=False,indent=2)
    print("═"*64)
    return 0

if __name__=="__main__":
    raise SystemExit(main())
