#!/usr/bin/env python3
"""ÜR-7 — İş merkezi + sonlu-kapasite ÇİZELGELEME testi (canlı API).

Kapsam: iş merkezi CRUD, üretim emrini iş merkezine ileri çizelgeleme (forward scheduling),
kapasite aşımı reddi, kapasite yük (load) görünümü. Pozitif + negatif.
Hesap: test@ofu.com / Ofu2026!Demo.
"""
from __future__ import annotations
import base64, json, sys, uuid, itertools
from datetime import date, timedelta
import httpx

for s in (sys.stdout, sys.stderr):
    try: s.reconfigure(encoding="utf-8")
    except Exception: pass

BASE="http://localhost:8000"; EMAIL="test@ofu.com"; PW="Ofu2026!Demo"
TODAY=date.today(); RUN=uuid.uuid4().hex[:5].upper(); _SEQ=itertools.count(1); MARK="[OFU-CAP]"

class ApiError(Exception):
    def __init__(s,st,b): s.status=st; s.body=b; super().__init__(f"{st}: {str(b)[:200]}")
class Api:
    def __init__(s,t,tid): s.c=httpx.Client(base_url=BASE,headers={"Authorization":"Bearer "+t,"X-Tenant-ID":tid,"Content-Type":"application/json"},timeout=60)
    def rq(s,m,p,b=None,q=None):
        r=s.c.request(m,p,json=b,params=q)
        if r.status_code>=400:
            try: jb=r.json()
            except Exception: jb=r.text
            raise ApiError(r.status_code,jb)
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

PASS=0; FAIL=0
def check(name,cond,info=""):
    global PASS,FAIL
    if cond: PASS+=1; print(f"  ✓ {name}{(' — '+info) if info else ''}")
    else: FAIL+=1; print(f"  ✗ {name}{(' — '+info) if info else ''}")
def reject(fn):
    try: fn(); return (False,None)
    except ApiError as e: return (True,e.status)

def main():
    tok,tid=login(); a=Api(tok,tid)
    uom={u["code"]:u["id"] for u in D(a.g("/api/v1/units-of-measure"))}
    wh=D(a.g("/api/v1/warehouses"))[0]["id"]
    print(f"== ÜR-7 Kapasite/Çizelgeleme Testi (run {RUN}) ==\n")

    # finished malzeme + BOM + bileşen (üretim emri için)
    def mat(name,mt,proc,uc):
        n=next(_SEQ)
        return D(a.post("/api/v1/materials",{"material_number":f"CP{RUN}{n:03d}"[:38],"name":f"{MARK} {name}",
            "material_type":mt,"procurement_type":proc,"base_unit_of_measure_id":uom[uc],
            "stock_management_enabled":True,"allow_negative_stock":True,"is_active":True,"all_branches":True}))["id"]
    comp=mat("bilesen","raw_material","purchase","KG")
    fin=mat("mamul","finished_good","production","ADET")
    bom=D(a.post("/api/v1/bom",{"material_id":fin,"bom_code":f"CPB{RUN}"[:38],"name":f"{MARK} bom",
        "base_unit_id":uom["ADET"],"base_quantity":"1","status":"DRAFT",
        "lines":[{"line_number":1,"component_material_id":comp,"quantity":"1","unit_of_measure_id":uom["KG"]}]}))
    a.post(f"/api/v1/bom/{bom['id']}/activate")
    def order(qty):
        return D(a.post("/api/v1/production",{"material_id":fin,"planned_quantity":str(qty),"warehouse_id":wh,"notes":MARK}))

    # 1) İş merkezi oluştur (kapasite 10/gün)
    wc=D(a.post("/api/v1/production/work-centers",{"code":f"WC{RUN}1"[:10].ljust(10,"0"),"name":f"{MARK} Dikim Hattı","daily_capacity":"10"}))
    check("İş merkezi oluşturuldu (kapasite 10/gün)", f(wc.get("daily_capacity"))==10.0, f"id {wc['id'][:8]}")
    wc_id=wc["id"]

    # 2) Aynı kodla ikinci iş merkezi → 409
    rj,st=reject(lambda: a.post("/api/v1/production/work-centers",{"code":wc["code"],"name":"dup","daily_capacity":"5"}))
    check("Yinelenen iş merkezi kodu reddedilir", rj and st==409, f"HTTP {st}")

    # 3) Kapasite ≤ 0 → 422
    rj,st=reject(lambda: a.post("/api/v1/production/work-centers",{"code":f"WC{RUN}2"[:10].ljust(10,"0"),"name":"x","daily_capacity":"0"}))
    check("Sıfır kapasite reddedilir", rj and st in (400,422), f"HTTP {st}")

    # 4) 25 birimlik emri çizelgele → 3 gün (10+10+5), bitiş = start+2
    o1=order(25)
    start=TODAY
    s1=D(a.post(f"/api/v1/production/{o1['id']}/schedule",{"work_center_id":wc_id,"start_date":start.isoformat()}))
    exp_end=(start+timedelta(days=2)).isoformat()
    check("25 birim çizelgelendi (3 gün)", s1.get("scheduled_start")==start.isoformat() and s1.get("scheduled_end")==exp_end,
          f"{s1.get('scheduled_start')} → {s1.get('scheduled_end')}")

    # 5) İkinci emir (10 birim) AYNI başlangıç → ilk gün dolu (10) → kapasite aşımı 409
    o2=order(10)
    rj,st=reject(lambda: a.post(f"/api/v1/production/{o2['id']}/schedule",{"work_center_id":wc_id,"start_date":start.isoformat()}))
    check("Kapasite aşımı reddedilir (aynı gün)", rj and st==409, f"HTTP {st}")

    # 6) İkinci emri ilk biten sonra (start+3) çizelgele → OK
    start2=(start+timedelta(days=3))
    s2=D(a.post(f"/api/v1/production/{o2['id']}/schedule",{"work_center_id":wc_id,"start_date":start2.isoformat()}))
    check("İkinci emir boş güne çizelgelendi", s2.get("scheduled_start")==start2.isoformat(), f"start {s2.get('scheduled_start')}")

    # 7) Kapasite yükü görünümü: gün bazında yük doğru mu?
    load=D(a.g(f"/api/v1/production/work-centers/{wc_id}/load",date_from=start.isoformat(),date_to=start2.isoformat()))
    by={d["day"]:f(d["load"]) for d in load["days"]}
    ok=(by.get(start.isoformat())==10.0 and by.get((start+timedelta(days=1)).isoformat())==10.0
        and by.get((start+timedelta(days=2)).isoformat())==5.0 and by.get(start2.isoformat())==10.0)
    check("Kapasite yükü gün bazında doğru", ok, f"D={by.get(start.isoformat())},D+1={by.get((start+timedelta(days=1)).isoformat())},D+2={by.get((start+timedelta(days=2)).isoformat())},D+3={by.get(start2.isoformat())}")

    # 8) Geçersiz iş merkezine çizelgeleme → 400/404
    rj,st=reject(lambda: a.post(f"/api/v1/production/{order(5)['id']}/schedule",{"work_center_id":str(uuid.uuid4()),"start_date":start.isoformat()}))
    check("Geçersiz iş merkezi reddedilir", rj and st in (400,404), f"HTTP {st}")

    # 9) Yeniden çizelgeleme (aynı emir, farklı başlangıç) güncellenir
    s1b=D(a.post(f"/api/v1/production/{o1['id']}/schedule",{"work_center_id":wc_id,"start_date":(start+timedelta(days=10)).isoformat()}))
    check("Aynı emir yeniden çizelgelenebilir (upsert)", s1b.get("scheduled_start")==(start+timedelta(days=10)).isoformat(), f"yeni start {s1b.get('scheduled_start')}")

    print("\n"+"═"*56)
    print(f"  ÜR-7: {PASS} PASS · {FAIL} FAIL · {PASS+FAIL} kontrol")
    print("═"*56)
    return 0 if FAIL==0 else 1

if __name__=="__main__": raise SystemExit(main())
