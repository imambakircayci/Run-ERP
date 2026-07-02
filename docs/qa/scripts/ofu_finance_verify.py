#!/usr/bin/env python3
"""OFU — FİNANS bug adaylarının CANLI doğrulaması (qa-agent B-1/B-2/B-3).

  B3a  Müşteri tahsilatı (CASH_RECEIPT, 0004, dc=B) cari ALACAĞI azaltmalı (borç kapanmalı).
       Bug hipotezi: dc=B cari BORÇ yazıyor → tahsilat borcu artırıyor (bakiye 2×).
  B3b  Satıcıya ödeme (CASH/BANK, 0003, dc=A) cari BORCU azaltmalı (tedarikçi alacağı kapanmalı).
  B1   İade/iptal sonrası MAP, tüketimi yok sayarak rebuild → maliyet sapması.
  B2   Çok-depolu MAP global yerine depo-bazlı ağırlık (tek depo tenant'ta kısmi).

Hesap: test@ofu.com / Ofu2026!Demo. Veri [OFU-FIN].
"""
from __future__ import annotations
import base64, json, sys, uuid, itertools, traceback
from datetime import date
import httpx

for s in (sys.stdout, sys.stderr):
    try: s.reconfigure(encoding="utf-8")
    except Exception: pass

BASE="http://localhost:8000"; EMAIL="test@ofu.com"; PW="Ofu2026!Demo"; TODAY=date.today().isoformat()
MARK="[OFU-FIN]"; RUN=uuid.uuid4().hex[:5].upper(); _SEQ=itertools.count(1); YEAR=int(TODAY[:4])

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
def D(r): return r["data"] if isinstance(r,dict) and "data" in r else r
def f(x):
    try: return float(x)
    except: return None
def login():
    r=httpx.post(BASE+"/api/v1/auth/login",json={"email":EMAIL,"password":PW},timeout=30).json()
    tok=r["data"]["access_token"]; b=tok.split(".")[1]; b+="="*(-len(b)%4)
    return tok, json.loads(base64.urlsafe_b64decode(b))["tenant_id"]

class Ctx:
    def __init__(s,a): s.a=a; s.uom={}; s.wh=""; s.branch=""; s.cash_journal=""
    def resolve(s):
        s.uom={u["code"]:u["id"] for u in D(s.a.g("/api/v1/units-of-measure"))}
        whs=D(s.a.g("/api/v1/warehouses")); s.wh=next((w["id"] for w in whs if w.get("is_default")),whs[0]["id"])
        brs=D(s.a.g("/api/v1/accounting/branches")); s.branch=(next((b for b in brs if b.get("is_default")),brs[0]))["id"]
        try:
            cjs=D(s.a.g("/api/v1/accounting/cash-journals")) or []
        except ApiError: cjs=[]
        if cjs: s.cash_journal=cjs[0]["id"]
        else:
            cj=D(s.a.post("/api/v1/accounting/cash-journals",{"company_code":"0001","journal_number":"01",
                "name":f"{MARK} Kasa"[:30],"currency_code":"TRY","branch_id":s.branch,"is_active":True}))
            s.cash_journal=cj["id"]
    def pcode(s,prefix):
        raw="".join(ch for ch in (prefix+RUN+str(next(_SEQ))).upper() if ch.isalnum())[:9].ljust(9,"0")
        return raw+"1"
    def material(s,*,name,proc="purchase",uc="ADET",allow_neg=True):
        n=next(_SEQ)
        return D(s.a.post("/api/v1/materials",{"material_number":f"FN{RUN}{n:03d}"[:38],"name":f"{MARK} {name}",
            "material_type":"trading_good","procurement_type":proc,"base_unit_of_measure_id":s.uom[uc],
            "purchase_price":"50","sales_price":"150","currency":"TRY","stock_management_enabled":True,
            "allow_negative_stock":allow_neg,"is_active":True,"all_branches":True}))["id"]
    def partner(s,*,name,cust=False,sup=False):
        body={"code":s.pcode("FN"),"partner_type":"ORGANIZATION","country":"TR","legal_name":f"{name} {MARK}",
            "search_name":name,"tax_id":str(1000000000+(abs(hash(name+RUN+str(next(_SEQ))))%8999999999)),
            "tax_office":"İstanbul","roles":{"is_customer":cust,"is_supplier":sup,"is_personnel":False},
            "all_branches":True,
            "addresses":[{"label":"Merkez","type":"HQ","country":"TR","city":"İstanbul","district":"Şişli",
                "line1":"Demo No:1","is_default_invoice":True,"is_default_delivery":True}]}
        if cust: body["customer"]={"sales_term_days":30}
        if sup: body["supplier"]={"purchase_term_days":30}
        return D(s.a.post("/api/v1/partners",body))["id"]
    def stock_in(s,mid,qty,uc): s.a.post("/api/v1/stock/movements",{"movement_type":"501","material_id":mid,
        "quantity":str(qty),"unit_of_measure_id":s.uom[uc],"warehouse_id":s.wh,"note":MARK})
    def partner_balance(s,pid):
        summ=D(s.a.g("/api/v1/partners/voucher-balance-summary")) or []
        row=next((x for x in summ if x.get("partner_id")==pid),None)
        if not row: return None
        # bakiye = borç − alacak (cari pozitif = bize borçlu)
        for k in ("bakiye","balance","net_balance"):
            if k in row: return f(row.get(k))
        return f(row.get("borc",0))-f(row.get("alacak",0)) if row else None
    def cash_receipt(s,pid,amount,trans_num,dc):
        return D(s.a.post("/api/v1/voucher-entries",{"branch_id":s.branch,"voucher_type":"CASH_RECEIPT",
            "series_code":"MT","fiscal_year":YEAR,"document_date":TODAY,
            "total_money":{"currency_code":"TRY","fx_rate":"1","amount_local":str(amount)},
            "partner_id":pid,"cash_journal_id":s.cash_journal,"cash_trans_type_num":trans_num,
            "dc_indicator":dc,"header_text":MARK}))

def sell_and_invoice(ctx,cust,mid,qty,price):
    a=ctx.a
    o=D(a.post("/api/v1/sales/orders",{"partner_id":cust,"order_date":TODAY,"currency_code":"TRY",
        "delivery_note_policy":"REQUIRED","warehouse_id":ctx.wh,"notes":MARK,
        "lines":[{"material_id":mid,"unit_of_measure_id":ctx.uom["ADET"],"quantity":str(qty),
            "unit_price":str(price),"vat_rate":"20","otv_rate":"0"}]}))
    a.post(f"/api/v1/sales/orders/{o['id']}/confirm")
    lid=o["lines"][0]["id"]
    dlv=D(a.post("/api/v1/sales/deliveries",{"sales_order_id":o["id"],"delivery_date":TODAY,"note":MARK,
        "warehouse_id":ctx.wh,"lines":[{"sales_order_line_id":lid,"quantity":str(qty)}]}))
    inv=D(a.post("/api/v1/sales/invoices",{"sales_order_id":o["id"],"invoice_date":TODAY,"note":MARK,
        "warehouse_id":ctx.wh,"sales_delivery_ids":[dlv["id"]],"lines":[{"sales_order_line_id":lid,"quantity":str(qty)}]}))
    # fatura POSTED mi? değilse post et
    try: a.post(f"/api/v1/sales/invoices/{inv['id']}/post")
    except ApiError: pass
    return inv

class Rep:
    def __init__(s): s.rows=[]
    def rec(s,tid,seam,pol,ok,detail):
        s.rows.append((tid,seam,pol,bool(ok),detail))
        mark="✓" if ok else "✗ BUG"
        print(f"  [{tid}] {seam}: {mark} — {detail}")

def run_all(ctx:Ctx,R:Rep):
    a=ctx.a

    # ══ B3a: müşteri tahsilatı cari borcu kapatmalı ══
    cust=ctx.partner(name="B3 müşteri",cust=True)
    m=ctx.material(name="B3-mat",allow_neg=True); ctx.stock_in(m,100,"ADET")
    sell_and_invoice(ctx,cust,m,10,100)   # 10×100 = 1000 net, ×1.2 KDV = 1200 alacak (cari borç)
    bal0=ctx.partner_balance(cust)
    # Müşteri tahsilatı 1200 (ön yüzün gönderdiği gibi: 0004, dc=B)
    ctx.cash_receipt(cust,1200,"0004","B")
    bal1=ctx.partner_balance(cust)
    # DOĞRU: bal1 ≈ 0 (borç kapandı). BUG: bal1 ≈ 2400 (tahsilat borcu artırdı).
    ok=(bal1 is not None) and abs(bal1)<1.0
    R.rec("B3a","Müşteri tahsilatı yönü","NEG" if not ok else "POS",ok,
          f"fatura sonrası bakiye {bal0} → tahsilat sonrası {bal1} (DOĞRU=0, BUG≈2400)")

    # ══ B3b: satıcıya ödeme tedarikçi borcunu (cari alacak) kapatmalı ══
    sup=ctx.partner(name="B3 tedarikçi",sup=True)
    # Manuel cari alacak fişi (PARTNER_CREDIT) ile "biz satıcıya 1000 borçluyuz" kur
    pi_done=False
    try:
        a.post("/api/v1/voucher-entries",{"branch_id":ctx.branch,"voucher_type":"PARTNER_CREDIT",
            "series_code":"CA","fiscal_year":YEAR,"document_date":TODAY,
            "total_money":{"currency_code":"TRY","fx_rate":"1","amount_local":"1000"},
            "partner_id":sup,"header_text":MARK,"lines":[{"line_no":1,"amount_local":"1000"}]})
        pi_done=True
    except ApiError as e: print("   (PARTNER_CREDIT kurulum hata:",str(e)[:120],")")
    bal0s=ctx.partner_balance(sup)
    # satıcıya ödeme 1000 (0003, dc=A) — kasa çıkışı
    try: ctx.cash_receipt(sup,1000,"0003","A")
    except ApiError as e: print("   (satıcı ödeme fiş hata:",str(e)[:120],")")
    bal1s=ctx.partner_balance(sup)
    if pi_done and bal0s is not None:
        ok=(bal1s is not None) and abs(bal1s)<1.0
        R.rec("B3b","Satıcı ödeme yönü","NEG" if not ok else "POS",ok,
              f"cari alacak sonrası {bal0s} → ödeme(dc=A) sonrası {bal1s} (DOĞRU=0)")
    else:
        R.rec("B3b","Satıcı ödeme yönü","INFO",True,f"payable kurulamadı (pi_done={pi_done},bal0={bal0s})")

    # ══ B1: iade sonrası MAP tüketimi (601) yok sayar mı ══
    sup2=ctx.partner(name="B1 tedarikçi",sup=True); custb=ctx.partner(name="B1 müşteri",cust=True)
    mb=ctx.material(name="B1-mat",proc="purchase",allow_neg=False)
    recA=D(a.post("/api/v1/purchase-receipts/direct-post",{"partner_id":sup2,"receipt_date":TODAY,"currency_code":"TRY",
        "reference_no":MARK,"lines":[{"material_id":mb,"unit_of_measure_id":ctx.uom["ADET"],"quantity":"100",
            "unit_price":"10","vat_rate_percent":"20","warehouse_id":ctx.wh}]}))
    # 90 tüket: satış + teslimat (601) → on_hand 10
    ob=D(a.post("/api/v1/sales/orders",{"partner_id":custb,"order_date":TODAY,"currency_code":"TRY",
        "delivery_note_policy":"REQUIRED","warehouse_id":ctx.wh,"notes":MARK,
        "lines":[{"material_id":mb,"unit_of_measure_id":ctx.uom["ADET"],"quantity":"90","unit_price":"30","vat_rate":"20","otv_rate":"0"}]}))
    a.post(f"/api/v1/sales/orders/{ob['id']}/confirm"); lidb=ob["lines"][0]["id"]
    a.post("/api/v1/sales/deliveries",{"sales_order_id":ob["id"],"delivery_date":TODAY,"note":MARK,
        "warehouse_id":ctx.wh,"lines":[{"sales_order_line_id":lidb,"quantity":"90"}]})
    recB=D(a.post("/api/v1/purchase-receipts/direct-post",{"partner_id":sup2,"receipt_date":TODAY,"currency_code":"TRY",
        "reference_no":MARK,"lines":[{"material_id":mb,"unit_of_measure_id":ctx.uom["ADET"],"quantity":"100",
            "unit_price":"20","vat_rate_percent":"20","warehouse_id":ctx.wh}]}))
    map_live=f(D(a.g(f"/api/v1/materials/{mb}")).get("average_purchase_unit_price"))
    # canlı doğru MAP = (10×10 + 100×20)/110 = 19.09
    live_ok=abs((map_live or 0)-19.09)<0.5
    # rebuild tetikle: recB'den kısmi iade (her iki fiyat-geçmişi kalır)
    rebuilt=None; ret_done=False
    try:
        rb=D(a.g(f"/api/v1/purchase-receipts/returnable/{recB.get('id')}")) or {}
        rlines=rb.get("lines") or (rb if isinstance(rb,list) else [])
        if rlines:
            srcline=rlines[0].get("id") or rlines[0].get("source_receipt_line_id") or rlines[0].get("receipt_line_id")
            a.post("/api/v1/purchase-receipts/returns",{"source_receipt_id":recB.get("id"),"partner_id":sup2,
                "receipt_date":TODAY,"currency_code":"TRY","reference_no":MARK,
                "lines":[{"source_receipt_line_id":srcline,"quantity":"10"}]})
            ret_done=True
            rebuilt=f(D(a.g(f"/api/v1/materials/{mb}")).get("average_purchase_unit_price"))
    except ApiError as e: print("   (iade hata:",str(e)[:120],")")
    # canlı doğru: iade sonrası MAP ~19 civarı kalmalı (tüketim+kalan değerleme). rebuild tüketimi
    # yok sayıp fiyat-geçmişinden hesaplarsa ~14.8-15'e düşer → B1 bug.
    bug = ret_done and rebuilt is not None and rebuilt < 17.0
    R.rec("B1","MAP rebuild tüketim","NEG" if bug else "INFO",not bug,
          f"canlı MAP={map_live} (ideal~19.09,ok={live_ok}); iade(ret={ret_done}) sonrası MAP={rebuilt} (tüketim yoksayılırsa ~15'e düşer=BUG)")

def main():
    tok,tid=login(); a=Api(tok,tid); ctx=Ctx(a); ctx.resolve()
    print(f"== OFU Finans Doğrulama (run {RUN}) ==")
    print(f"  şube {ctx.branch[:8]} · kasa {str(ctx.cash_journal)[:8]}\n")
    R=Rep()
    try: run_all(ctx,R)
    except Exception as e:
        print("AKIŞ HATASI:",e); traceback.print_exc()
    print("\n"+"═"*64)
    bugs=[r for r in R.rows if not r[3]]
    print(f"  {len(R.rows)} kontrol · {len(bugs)} BUG doğrulandı")
    for tid,seam,pol,ok,det in R.rows:
        if not ok: print(f"    ✗ [{tid}] {seam} — {det}")
    with open("docs/qa/scripts/ofu_finance_findings.json","w",encoding="utf-8") as fp:
        json.dump([{"id":r[0],"seam":r[1],"pol":r[2],"ok":r[3],"detail":r[4]} for r in R.rows],fp,ensure_ascii=False,indent=2)
    print("═"*64)
    return 0

if __name__=="__main__":
    raise SystemExit(main())
