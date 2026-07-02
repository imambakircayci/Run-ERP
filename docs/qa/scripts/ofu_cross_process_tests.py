#!/usr/bin/env python3
"""OFU — SÜREÇLER ARASI (cross-process) ENTEGRASYON testleri.

Amaç: tek tek süreçleri değil, süreçlerin BİRLİKTE hareketindeki hataları bulmak.
Örn: cari ↔ satış bağı, malzeme stoğu ↔ satış/satınalma, üretim ↔ stok ↔ satış,
iade ↔ stok ↔ cari, belge durum/silme kaskadı, birim/kur tutarlılığı.

Her senaryo bir "dikiş noktası" (seam) etrafında pozitif (POS) veya negatif (NEG) kuruludur.
NEG senaryolar İSTENEN davranışı (red) bekler; sistem yanlışlıkla İZİN verirse → BUG (süreç
bağı açığı) olarak raporlanır. POS senaryolar doğru entegrasyonu doğrular.

Çalıştırma: python docs/qa/scripts/ofu_cross_process_tests.py
Hesap: test@ofu.com / Ofu2026!Demo (OFU Tekstil). Veri [OFU-XP] işaretli.
"""
from __future__ import annotations
import base64, json, sys, uuid, itertools, traceback
from datetime import date
import httpx

for s in (sys.stdout, sys.stderr):
    try: s.reconfigure(encoding="utf-8")
    except Exception: pass

BASE="http://localhost:8000"; EMAIL="test@ofu.com"; PW="Ofu2026!Demo"; TODAY=date.today().isoformat()
MARK="[OFU-XP]"; RUN=uuid.uuid4().hex[:5].upper(); _SEQ=itertools.count(1)

# ───────── HTTP ─────────
class ApiError(Exception):
    def __init__(s,m,p,st,b): s.status=st; s.body=b; super().__init__(f"{m} {p} -> {st}: {str(b)[:200]}")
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

# ───────── Bağlam + kurucular ─────────
class Ctx:
    def __init__(s,a): s.a=a; s.uom={}; s.wh=""; s.branch=""
    def resolve(s):
        s.uom={u["code"]:u["id"] for u in D(s.a.g("/api/v1/units-of-measure"))}
        whs=D(s.a.g("/api/v1/warehouses")); s.wh=next((w["id"] for w in whs if w.get("is_default")),whs[0]["id"])
        brs=D(s.a.g("/api/v1/accounting/branches")); s.branch=(next((b for b in brs if b.get("is_default")),brs[0]))["id"]
    def pcode(s,prefix):
        raw="".join(ch for ch in (prefix+RUN+str(next(_SEQ))).upper() if ch.isalnum())[:9].ljust(9,"0")
        return raw+"1"
    def material(s,*,name,mt="trading_good",proc="purchase",uc="ADET",allow_neg=False,active=True,
                 sales_blocked=False,purchase_blocked=False,buy="100",sell="150"):
        n=next(_SEQ)
        return D(s.a.post("/api/v1/materials",{"material_number":f"XP{RUN}{n:03d}"[:38],"name":f"{MARK} {name}",
            "material_type":mt,"procurement_type":proc,"base_unit_of_measure_id":s.uom[uc],
            "purchase_price":buy,"sales_price":sell,"currency":"TRY","stock_management_enabled":True,
            "allow_negative_stock":allow_neg,"is_active":active,"sales_blocked":sales_blocked,
            "purchase_blocked":purchase_blocked,"all_branches":True}))["id"]
    def partner(s,*,name,cust=False,sup=False,sales_blocked=False,purchasing_blocked=False,
                credit_limit=None,credit_blocked=False):
        body={"code":s.pcode("XP"),"partner_type":"ORGANIZATION","country":"TR","legal_name":f"{name} {MARK}",
            "search_name":name,"tax_id":str(1000000000+(abs(hash(name+RUN+str(next(_SEQ))))%8999999999)),
            "tax_office":"İstanbul","roles":{"is_customer":cust,"is_supplier":sup,"is_personnel":False},
            "all_branches":True,"credit_blocked":credit_blocked,
            "addresses":[{"label":"Merkez","type":"HQ","country":"TR","city":"İstanbul","district":"Şişli",
                "line1":"Demo No:1","is_default_invoice":True,"is_default_delivery":True}]}
        if credit_limit is not None: body["credit_limit"]=str(credit_limit); body["credit_limit_currency"]="TRY"
        if cust: body["customer"]={"sales_term_days":30,"sales_blocked":sales_blocked,
            **({"sales_block_reason":f"{MARK} test"} if sales_blocked else {})}
        if sup: body["supplier"]={"purchase_term_days":30,"purchasing_blocked":purchasing_blocked,
            **({"purchasing_block_reason":f"{MARK} test"} if purchasing_blocked else {})}
        return D(s.a.post("/api/v1/partners",body))["id"]
    def stock_in(s,mid,qty,uc): s.a.post("/api/v1/stock/movements",{"movement_type":"501","material_id":mid,
        "quantity":str(qty),"unit_of_measure_id":s.uom[uc],"warehouse_id":s.wh,"note":MARK})
    def bal(s,mid):
        try: b=D(s.a.g(f"/api/v1/stock/balances/{mid}"))
        except ApiError: return (0,0)
        if isinstance(b,list): return (sum(f(x.get("on_hand_quantity")) or 0 for x in b),sum(f(x.get("reserved_quantity")) or 0 for x in b))
        if isinstance(b,dict): return (f(b.get("on_hand_quantity")) or 0,f(b.get("reserved_quantity")) or 0)
        return (0,0)
    def order(s,cust,mid,qty,price,uc="ADET",policy="REQUIRED"):
        return D(s.a.post("/api/v1/sales/orders",{"partner_id":cust,"order_date":TODAY,"currency_code":"TRY",
            "delivery_note_policy":policy,"warehouse_id":s.wh,"notes":MARK,
            "lines":[{"material_id":mid,"unit_of_measure_id":s.uom[uc],"quantity":str(qty),"unit_price":str(price),
                "vat_rate":"20","otv_rate":"0"}]}))

# ───────── Rapor ─────────
class Rep:
    def __init__(s): s.rows=[]  # (id, seam, pol, ok, detail)
    def rec(s,tid,seam,pol,ok,detail):
        s.rows.append((tid,seam,pol,ok,detail))
        mark="✓" if ok else "✗ BUG" if pol=="NEG" else "✗"
        print(f"  [{tid}] {seam} {pol}: {mark} — {detail}")

def expect_reject(fn):
    """fn'i çalıştır; (rejected?, status, detail) döndür."""
    try:
        fn(); return (False,None,"İZİN VERİLDİ")
    except ApiError as e:
        return (True,e.status,f"red HTTP {e.status}")

# ═════════════ SENARYOLAR ═════════════
def run_all(ctx:Ctx, R:Rep):
    a=ctx.a

    # ─── SEAM A · CARİ ↔ SATIŞ ───
    # A1 NEG: sales_blocked müşteri → satış siparişi reddedilmeli
    m=ctx.material(name="A-mat",allow_neg=True); ctx.stock_in(m,100,"ADET")
    cust_sb=ctx.partner(name="Satış bloklu müşteri",cust=True,sales_blocked=True)
    rej,st,det=expect_reject(lambda: a.post("/api/v1/sales/orders/"+D(ctx.order(cust_sb,m,1,100))["id"]+"/confirm"))
    # not: oluşturma + confirm; oluşturma izin verirse confirm'de de bakılır
    R.rec("A1","Cari↔Satış","NEG",rej,f"sales_blocked müşteriye sipariş onayı: {det}")
    # A2 NEG: credit_blocked müşteri → onay reddedilmeli
    cust_cb=ctx.partner(name="Kredi bloklu müşteri",cust=True,credit_blocked=True)
    o=ctx.order(cust_cb,m,1,100)
    rej,st,det=expect_reject(lambda: a.post(f"/api/v1/sales/orders/{o['id']}/confirm"))
    R.rec("A2","Cari↔Satış","NEG",rej,f"credit_blocked müşteri onayı: {det}")
    # A3 NEG: kredi limiti aşımı → onay reddedilmeli (limit 100, sipariş 10x100=1000)
    cust_cl=ctx.partner(name="Limitli müşteri",cust=True,credit_limit=100)
    o=ctx.order(cust_cl,m,10,100)
    rej,st,det=expect_reject(lambda: a.post(f"/api/v1/sales/orders/{o['id']}/confirm"))
    R.rec("A3","Cari↔Satış","NEG",rej,f"kredi limiti(100) aşan 1200₺ sipariş onayı: {det}")
    # A4 NEG: tedarikçi-only partner satış müşterisi olarak kullanılamaz
    sup_only=ctx.partner(name="Sadece tedarikçi",sup=True)
    rej,st,det=expect_reject(lambda: ctx.order(sup_only,m,1,100))
    R.rec("A4","Cari↔Satış","NEG",rej,f"müşteri olmayan cariye satış siparişi: {det}")
    # A5 POS: normal müşteri → sipariş + onay OK
    cust_ok=ctx.partner(name="Normal müşteri",cust=True)
    try:
        o=ctx.order(cust_ok,m,2,100); a.post(f"/api/v1/sales/orders/{o['id']}/confirm")
        R.rec("A5","Cari↔Satış","POS",True,"normal müşteri sipariş+onay OK")
    except ApiError as e:
        R.rec("A5","Cari↔Satış","POS",False,f"beklenmedik red: {e}")

    # ─── SEAM B · CARİ ↔ SATINALMA ───
    mp=ctx.material(name="B-mat",proc="purchase",allow_neg=True)
    # B1 NEG: purchasing_blocked tedarikçi → mal kabul reddedilmeli
    sup_pb=ctx.partner(name="Satınalma bloklu tedarikçi",sup=True,purchasing_blocked=True)
    rej,st,det=expect_reject(lambda: a.post("/api/v1/purchase-receipts/direct-post",{"partner_id":sup_pb,
        "receipt_date":TODAY,"currency_code":"TRY","reference_no":MARK,
        "lines":[{"material_id":mp,"unit_of_measure_id":ctx.uom["ADET"],"quantity":"10","unit_price":"50",
            "vat_rate_percent":"20","warehouse_id":ctx.wh}]}))
    R.rec("B1","Cari↔Satınalma","NEG",rej,f"purchasing_blocked tedarikçiden mal kabul: {det}")
    # B2 NEG: müşteri-only partner tedarikçi olarak kullanılamaz (mal kabul)
    cust_only=ctx.partner(name="Sadece müşteri",cust=True)
    rej,st,det=expect_reject(lambda: a.post("/api/v1/purchase-receipts/direct-post",{"partner_id":cust_only,
        "receipt_date":TODAY,"currency_code":"TRY","reference_no":MARK,
        "lines":[{"material_id":mp,"unit_of_measure_id":ctx.uom["ADET"],"quantity":"10","unit_price":"50",
            "vat_rate_percent":"20","warehouse_id":ctx.wh}]}))
    R.rec("B2","Cari↔Satınalma","NEG",rej,f"tedarikçi olmayan cariden mal kabul: {det}")

    # ─── SEAM C · STOK ↔ SATIŞ ───
    cust=ctx.partner(name="C müşteri",cust=True)
    # C1 NEG: allow_negative=false malzemede stoktan fazla teslimat → red
    mc=ctx.material(name="C-mat",allow_neg=False); ctx.stock_in(mc,5,"ADET")
    o=ctx.order(cust,mc,10,100); a.post(f"/api/v1/sales/orders/{o['id']}/confirm")
    lid=o["lines"][0]["id"]
    rej,st,det=expect_reject(lambda: a.post("/api/v1/sales/deliveries",{"sales_order_id":o["id"],
        "delivery_date":TODAY,"note":MARK,"warehouse_id":ctx.wh,
        "lines":[{"sales_order_line_id":lid,"quantity":"10"}]}))
    R.rec("C1","Stok↔Satış","NEG",rej,f"stok 5 iken 10 teslimat (negatif kapalı): {det}")
    # C2 POS: onay stoğu rezerve ediyor mu?
    mr=ctx.material(name="C-rez",allow_neg=False); ctx.stock_in(mr,50,"ADET")
    _,rz0=ctx.bal(mr)
    o2=ctx.order(cust,mr,20,100); a.post(f"/api/v1/sales/orders/{o2['id']}/confirm")
    _,rz1=ctx.bal(mr)
    R.rec("C2","Stok↔Satış","POS",(rz1-rz0)>=20-0.01,f"onay sonrası rezerve {rz0}→{rz1} (beklenen +20)")
    # C3 NEG: rezerve stok başka siparişe açık kalmamalı (50 stok, 20 rezerve; 40 daha sipariş+teslimat → red)
    o3=ctx.order(cust,mr,40,100); a.post(f"/api/v1/sales/orders/{o3['id']}/confirm")
    lid3=o3["lines"][0]["id"]
    rej,st,det=expect_reject(lambda: a.post("/api/v1/sales/deliveries",{"sales_order_id":o3["id"],
        "delivery_date":TODAY,"note":MARK,"warehouse_id":ctx.wh,"lines":[{"sales_order_line_id":lid3,"quantity":"40"}]}))
    R.rec("C3","Stok↔Satış","NEG",rej,f"20 rezerveliyken 40 daha teslimat (kullanılabilir 30): {det}")
    # C4 NEG: sipariş > teslimat (fazla teslimat) → red
    mc4=ctx.material(name="C4-mat",allow_neg=True); ctx.stock_in(mc4,100,"ADET")
    o4=ctx.order(cust,mc4,5,100); a.post(f"/api/v1/sales/orders/{o4['id']}/confirm"); lid4=o4["lines"][0]["id"]
    rej,st,det=expect_reject(lambda: a.post("/api/v1/sales/deliveries",{"sales_order_id":o4["id"],
        "delivery_date":TODAY,"note":MARK,"warehouse_id":ctx.wh,"lines":[{"sales_order_line_id":lid4,"quantity":"50"}]}))
    R.rec("C4","Stok↔Satış","NEG",rej,f"5 sipariş satırına 50 teslimat: {det}")

    # ─── SEAM D · STOK ↔ SATINALMA ───
    sup=ctx.partner(name="D tedarikçi",sup=True); md=ctx.material(name="D-mat",proc="purchase",allow_neg=True)
    # D1 POS: mal kabul stoğu + ort. maliyeti güncelliyor
    on0,_=ctx.bal(md)
    a.post("/api/v1/purchase-receipts/direct-post",{"partner_id":sup,"receipt_date":TODAY,"currency_code":"TRY",
        "reference_no":MARK,"lines":[{"material_id":md,"unit_of_measure_id":ctx.uom["ADET"],"quantity":"40",
            "unit_price":"25","vat_rate_percent":"20","warehouse_id":ctx.wh}]})
    on1,_=ctx.bal(md); det=D(a.g(f"/api/v1/materials/{md}")); avg=f(det.get("average_purchase_unit_price"))
    R.rec("D1","Stok↔Satınalma","POS",(on1-on0)==40 and (avg or 0)>0,f"mal kabul +40 (stok {on0}→{on1}), ort.maliyet {avg}")
    # D2 NEG: miktar<=0 mal kabul → red
    rej,st,det=expect_reject(lambda: a.post("/api/v1/purchase-receipts/direct-post",{"partner_id":sup,
        "receipt_date":TODAY,"currency_code":"TRY","reference_no":MARK,
        "lines":[{"material_id":md,"unit_of_measure_id":ctx.uom["ADET"],"quantity":"0","unit_price":"25",
            "vat_rate_percent":"20","warehouse_id":ctx.wh}]}))
    R.rec("D2","Stok↔Satınalma","NEG",rej,f"0 miktarlı mal kabul: {det}")

    # ─── SEAM E · ÜRETİM ↔ STOK ↔ SATIŞ ───
    comp=ctx.material(name="E-bilesen",mt="raw_material",proc="purchase",uc="KG",allow_neg=False)
    fin=ctx.material(name="E-mamul",mt="finished_good",proc="production",uc="ADET",allow_neg=False)
    bom=D(a.post("/api/v1/bom",{"material_id":fin,"bom_code":f"XPB{RUN}"[:38],"name":f"{MARK} BOM",
        "base_unit_id":ctx.uom["ADET"],"base_quantity":"1","status":"DRAFT",
        "lines":[{"line_number":1,"component_material_id":comp,"quantity":"2","unit_of_measure_id":ctx.uom["KG"],"is_critical":True}]}))
    a.post(f"/api/v1/bom/{bom['id']}/activate")
    # E1 NEG: bileşen stoğu yokken üretim teyidi → red (negatif kapalı)
    po=D(a.post("/api/v1/production",{"material_id":fin,"planned_quantity":"10","warehouse_id":ctx.wh,"notes":MARK}))
    try: a.post(f"/api/v1/production/{po['id']}/release")
    except ApiError: pass
    rej,st,det=expect_reject(lambda: a.post(f"/api/v1/production/{po['id']}/confirm",{"quantity":"10","note":MARK}))
    R.rec("E1","Üretim↔Stok","NEG",rej,f"bileşensiz üretim teyidi (negatif kapalı): {det}")
    # E2 POS: bileşen verilince üretim tüketir+üretir
    ctx.stock_in(comp,100,"KG")
    po2=D(a.post("/api/v1/production",{"material_id":fin,"planned_quantity":"10","warehouse_id":ctx.wh,"notes":MARK}))
    try: a.post(f"/api/v1/production/{po2['id']}/release")
    except ApiError: pass
    c0,_=ctx.bal(comp); fzero,_=ctx.bal(fin)
    a.post(f"/api/v1/production/{po2['id']}/confirm",{"quantity":"10","note":MARK})
    c1,_=ctx.bal(comp); f1,_=ctx.bal(fin)
    R.rec("E2","Üretim↔Stok","POS",abs((c0-c1)-20)<0.01 and abs((f1-fzero)-10)<0.01,
          f"10 mamul: bileşen {c0}→{c1} (−20), mamul {fzero}→{f1} (+10)")

    # ─── SEAM F · İADE ↔ STOK ↔ CARİ ───
    cf=ctx.partner(name="F müşteri",cust=True); mf=ctx.material(name="F-mat",allow_neg=True); ctx.stock_in(mf,100,"ADET")
    o=ctx.order(cf,mf,10,200,"ADET","REQUIRED"); a.post(f"/api/v1/sales/orders/{o['id']}/confirm"); lid=o["lines"][0]["id"]
    dlv=D(a.post("/api/v1/sales/deliveries",{"sales_order_id":o["id"],"delivery_date":TODAY,"note":MARK,
        "warehouse_id":ctx.wh,"lines":[{"sales_order_line_id":lid,"quantity":"10"}]}))
    inv=D(a.post("/api/v1/sales/invoices",{"sales_order_id":o["id"],"invoice_date":TODAY,"note":MARK,
        "warehouse_id":ctx.wh,"sales_delivery_ids":[dlv["id"]],"lines":[{"sales_order_line_id":lid,"quantity":"10"}]}))
    rlines=D(a.g(f"/api/v1/sales/invoices/{inv['id']}/returnable-lines")) or []
    # F1 NEG: faturadan fazla iade (10 satıldı, 20 iade) → red
    if rlines:
        srcl=rlines[0]["source_invoice_line_id"]
        def over_return():
            cn=D(a.post("/api/v1/sales/invoices/credit-notes/draft",{"source_invoice_id":inv["id"],
                "invoice_date":TODAY,"note":MARK,"return_reason":MARK,
                "lines":[{"source_invoice_line_id":srcl,"quantity":"20"}]}))
            a.post(f"/api/v1/sales/invoices/{cn['id']}/credit-note/post")
        rej,st,det=expect_reject(over_return)
        R.rec("F1","İade↔Stok","NEG",rej,f"10 faturalıya 20 iade: {det}")
        # F2 POS: geçerli iade stoğu artırır
        on0,_=ctx.bal(mf)
        try:
            cn=D(a.post("/api/v1/sales/invoices/credit-notes/draft",{"source_invoice_id":inv["id"],
                "invoice_date":TODAY,"note":MARK,"return_reason":MARK,"lines":[{"source_invoice_line_id":srcl,"quantity":"4"}]}))
            cn=D(a.post(f"/api/v1/sales/invoices/{cn['id']}/credit-note/post")); on1,_=ctx.bal(mf)
            R.rec("F2","İade↔Stok","POS",abs((on1-on0)-4)<0.01,f"4 iade stoğu {on0}→{on1} (+4) + cari alacak düşer")
        except ApiError as e:
            R.rec("F2","İade↔Stok","POS",False,f"geçerli iade hata: {e}")
    else:
        R.rec("F1","İade↔Stok","NEG",False,"returnable-lines boş döndü (zincir kırık)")

    # ─── SEAM G · BELGE DURUM / SİLME KASKADI ───
    cg=ctx.partner(name="G müşteri",cust=True); mg=ctx.material(name="G-mat",allow_neg=True); ctx.stock_in(mg,100,"ADET")
    og=ctx.order(cg,mg,5,100,"ADET","REQUIRED"); a.post(f"/api/v1/sales/orders/{og['id']}/confirm"); lidg=og["lines"][0]["id"]
    dg=D(a.post("/api/v1/sales/deliveries",{"sales_order_id":og["id"],"delivery_date":TODAY,"note":MARK,
        "warehouse_id":ctx.wh,"lines":[{"sales_order_line_id":lidg,"quantity":"5"}]}))
    # G1 NEG: teslimatı olan siparişi silmek → red (kaskad bütünlüğü)
    rej,st,det=expect_reject(lambda: a.delete(f"/api/v1/sales/orders/{og['id']}"))
    R.rec("G1","Belge/Silme","NEG",rej,f"teslimatı olan siparişi silme: {det}")
    # G2 NEG: malzemeyi pasifleştirip açık siparişte kullanmak — pasif malzemeyle YENİ sipariş reddedilmeli
    a.patch(f"/api/v1/materials/{mg}",{"is_active":False})
    rej,st,det=expect_reject(lambda: ctx.order(cg,mg,1,100))
    R.rec("G2","Malzeme↔Satış","NEG",rej,f"pasifleştirilen malzemeyle yeni sipariş: {det}")
    # G3 NEG: teyit edilmiş üretim emrini iptal (storno yok) → red
    comp2=ctx.material(name="G-bilesen",mt="raw_material",proc="purchase",uc="KG",allow_neg=True); ctx.stock_in(comp2,50,"KG")
    fin2=ctx.material(name="G-mamul",mt="finished_good",proc="production",uc="ADET",allow_neg=True)
    b2=D(a.post("/api/v1/bom",{"material_id":fin2,"bom_code":f"XPG{RUN}"[:38],"name":f"{MARK} BOM2",
        "base_unit_id":ctx.uom["ADET"],"base_quantity":"1","status":"DRAFT",
        "lines":[{"line_number":1,"component_material_id":comp2,"quantity":"1","unit_of_measure_id":ctx.uom["KG"],"is_critical":False}]}))
    a.post(f"/api/v1/bom/{b2['id']}/activate")
    pg=D(a.post("/api/v1/production",{"material_id":fin2,"planned_quantity":"5","warehouse_id":ctx.wh,"notes":MARK}))
    try: a.post(f"/api/v1/production/{pg['id']}/release")
    except ApiError: pass
    a.post(f"/api/v1/production/{pg['id']}/confirm",{"quantity":"5","note":MARK})
    rej,st,det=expect_reject(lambda: a.post(f"/api/v1/production/{pg['id']}/cancel"))
    R.rec("G3","Üretim/Durum","NEG",rej,f"teyitli üretim emrini iptal: {det}")

    # ─── SEAM H · BİRİM / KUR TUTARLILIĞI ───
    # H1 NEG: satırda malzemeye ait olmayan/yanlış birimle satış (KG malzemeyi ADET ile)
    ch=ctx.partner(name="H müşteri",cust=True); mh=ctx.material(name="H-mat-kg",uc="KG",allow_neg=True); ctx.stock_in(mh,100,"KG")
    rej,st,det=expect_reject(lambda: a.post("/api/v1/sales/orders",{"partner_id":ch,"order_date":TODAY,
        "currency_code":"TRY","delivery_note_policy":"NOT_USED","warehouse_id":ctx.wh,"notes":MARK,
        "lines":[{"material_id":mh,"unit_of_measure_id":ctx.uom["LT"],"quantity":"1","unit_price":"100","vat_rate":"20","otv_rate":"0"}]}))
    R.rec("H1","Birim↔Satış","NEG",rej,f"KG malzemeyi LT birimiyle satış: {det}")
    # H2 EDGE: ondalık miktar hassasiyeti round-trip (0.001)
    me=ctx.material(name="H-edge",allow_neg=True); ctx.stock_in(me,10,"ADET")
    try:
        oe=ctx.order(ch,me,"0.125",100,"ADET","NOT_USED"); q=f(oe["lines"][0].get("quantity"))
        R.rec("H2","Birim/Hassasiyet","EDGE",abs((q or 0)-0.125)<1e-6,f"0.125 miktar round-trip: {q}")
    except ApiError as e:
        R.rec("H2","Birim/Hassasiyet","EDGE",False,f"ondalık miktar hata: {e}")

    # ─── SEAM I · CARİ BAKİYE ENTEGRASYONU ───
    ci=ctx.partner(name="I müşteri",cust=True); mi=ctx.material(name="I-mat",allow_neg=True); ctx.stock_in(mi,100,"ADET")
    oi=ctx.order(ci,mi,10,100,"ADET","REQUIRED"); a.post(f"/api/v1/sales/orders/{oi['id']}/confirm"); lidi=oi["lines"][0]["id"]
    di=D(a.post("/api/v1/sales/deliveries",{"sales_order_id":oi["id"],"delivery_date":TODAY,"note":MARK,
        "warehouse_id":ctx.wh,"lines":[{"sales_order_line_id":lidi,"quantity":"10"}]}))
    a.post("/api/v1/sales/invoices",{"sales_order_id":oi["id"],"invoice_date":TODAY,"note":MARK,
        "warehouse_id":ctx.wh,"sales_delivery_ids":[di["id"]],"lines":[{"sales_order_line_id":lidi,"quantity":"10"}]})
    summ=D(a.g("/api/v1/partners/voucher-balance-summary")) or []
    row=next((x for x in summ if x.get("partner_id")==ci),None)
    # 10×100=1000 net ×1.2 = 1200 alacak (borc)
    bakiye=f(row.get("bakiye")) if row else None
    R.rec("I1","Satış↔Cari","POS",row is not None and abs((bakiye or 0)-1200)<0.5,
          f"10×100₺ KDV'li fatura → cari bakiye {bakiye} (beklenen 1200)")

# ───────── Koşucu ─────────
def main():
    tok,tid=login(); a=Api(tok,tid); ctx=Ctx(a); ctx.resolve()
    print(f"== OFU Cross-Process Entegrasyon Testleri (run {RUN}) ==")
    print(f"  uom {list(ctx.uom)[:4]}... · depo {ctx.wh[:8]} · şube {ctx.branch[:8]}\n")
    R=Rep()
    try: run_all(ctx,R)
    except Exception as e:
        print("AKIŞ HATASI:",e); traceback.print_exc()
    # Özet
    print("\n"+"═"*64)
    pos=[r for r in R.rows if r[2] in ("POS","EDGE")]; neg=[r for r in R.rows if r[2]=="NEG"]
    pos_ok=sum(1 for r in pos if r[3]); neg_ok=sum(1 for r in neg if r[3])
    bugs=[r for r in neg if not r[3]]; pos_fail=[r for r in pos if not r[3]]
    print(f"  POZİTİF/EDGE: {pos_ok}/{len(pos)} OK · NEGATİF: {neg_ok}/{len(neg)} doğru reddetti")
    if bugs:
        print(f"\n  ⚠ {len(bugs)} SÜREÇ BAĞI AÇIĞI (negatif ama sistem İZİN verdi):")
        for tid,seam,_,_,det in bugs: print(f"    ✗ [{tid}] {seam} — {det}")
    if pos_fail:
        print(f"\n  ⚠ {len(pos_fail)} POZİTİF AKIŞ HATASI:")
        for tid,seam,_,_,det in pos_fail: print(f"    ✗ [{tid}] {seam} — {det}")
    with open("docs/qa/scripts/ofu_cross_process_findings.json","w",encoding="utf-8") as fp:
        json.dump([{"id":r[0],"seam":r[1],"pol":r[2],"ok":r[3],"detail":r[4]} for r in R.rows],fp,ensure_ascii=False,indent=2)
    print("═"*64)
    return 0

if __name__=="__main__":
    raise SystemExit(main())
