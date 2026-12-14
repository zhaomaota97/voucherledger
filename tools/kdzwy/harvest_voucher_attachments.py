import time, re, json, os, sys, urllib.request
from selenium import webdriver
from selenium.webdriver.edge.options import Options
from selenium.webdriver.common.by import By
from selenium.webdriver.common.action_chains import ActionChains
import os

OUT = r"C:\Users\ning\Desktop\test"
STORE = os.path.join(OUT, "kdzwy-voucher-attach")
PROFILE = OUT + r"\.edge-kdzwy2"
PERIOD = sys.argv[1] if len(sys.argv) > 1 else "202610"
os.makedirs(STORE, exist_ok=True)

opts = Options()
opts.add_argument("--headless=new")
opts.add_argument("--window-size=1680,1200")
opts.add_argument("--disable-gpu")
opts.add_argument("--lang=zh-CN")
opts.add_argument(rf"--user-data-dir={PROFILE}")
d = webdriver.Edge(options=opts)
d.set_page_load_timeout(120)


def click(t, w=1.6):
    for el in d.find_elements(By.XPATH, f"//*[normalize-space(text())='{t}']"):
        try:
            if el.is_displayed():
                el.click(); time.sleep(w); return True
        except Exception:
            pass
    return False


def dl(url, path):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    data = urllib.request.urlopen(req, timeout=60).read()
    with open(path, "wb") as f:
        f.write(data)
    return len(data)


try:
    d.get("https://gj.kdzwy.com/index_new.html"); time.sleep(5)
    a = d.find_element(By.ID, "log-account"); a.clear(); a.send_keys(os.environ.get("KD_PHONE", ""))
    p = d.find_element(By.ID, "log-pwd"); p.clear(); p.send_keys(os.environ.get("KD_PASSWORD", ""))
    for el in d.find_elements(By.XPATH, "//*[normalize-space(text())='立即登录']"):
        try:
            ActionChains(d).move_to_element(el).pause(.2).click(el).perform(); break
        except Exception:
            pass
    time.sleep(9)
    click("记账报税", 3); click("记账", 3); click("记账服务", 7); click("进账簿", 3)
    for _ in range(20):
        ok = False
        for h in d.window_handles:
            try:
                d.switch_to.window(h)
                if "default.jsp" in d.current_url:
                    ok = True; break
            except Exception:
                pass
        if ok:
            break
        time.sleep(2)
    time.sleep(8)
    click("查凭证", 8)
    time.sleep(10)

    d.execute_script(
        """
      const per=arguments[0];
      const fr=[...document.querySelectorAll('iframe')].find(f=>(f.getAttribute('src')||'').includes('voucher-list'));
      if(fr) fr.src='/voucher/voucher-list.jsp?showPeriod='+per;
    """,
        PERIOD,
    )
    time.sleep(10)

    # 把每页调大，拿全
    d.execute_script("""
      const fr=[...document.querySelectorAll('iframe')].find(f=>(f.getAttribute('src')||'').includes('voucher-list'));
      try { fr.contentWindow.jQuery('#grid').jqGrid('setGridParam',{rowNum:1000}).trigger('reloadGrid'); } catch(e){}
    """)
    time.sleep(6)

    rows = d.execute_script("""
      const fr=[...document.querySelectorAll('iframe')].find(f=>(f.getAttribute('src')||'').includes('voucher-list'));
      const doc=fr.contentDocument;
      return [...doc.querySelectorAll('.ui-jqgrid-btable tbody tr')].map(tr=>({id:tr.id, t:(tr.innerText||'').replace(/\\s+/g,' ')})).filter(r=>r.t.trim());
    """)
    print(f"{PERIOD}: 行 {len(rows)}")

    targets = []
    for r in rows:
        m = re.search(r"([1-9]\d*)\s*张", r["t"])
        if not m:
            continue
        mdate = re.search(r"(\d{4}-\d{2}-\d{2})", r["t"])
        mvno = re.search(r"(记-\d+)", r["t"])
        targets.append({"id": r["id"], "date": mdate.group(1) if mdate else "", "vno": mvno.group(1) if mvno else ""})
    print("带附件凭证:", len(targets))

    ids = [t["id"] for t in targets]
    # 批量取附件列表（页面内并发）
    lists = {}
    for i in range(0, len(ids), 40):
        chunk = ids[i : i + 40]
        res = d.execute_async_script(
            """
          const ids=arguments[0], done=arguments[arguments.length-1];
          Promise.all(ids.map(id=>fetch(`/gl/ebook?m=listByVoucherId&voucherId=${id}`,{credentials:'include'})
            .then(r=>r.json()).then(j=>({id, items:(j.data&&j.data.items)||[]})).catch(()=>({id, items:[]}))
          )).then(done);
        """,
            chunk,
        )
        for r in res:
            lists[r["id"]] = r["items"]
        print(f"  已取 {min(i+40, len(ids))}/{len(ids)}")

    meta = []
    for t in targets:
        items = lists.get(t["id"], [])
        rec = {"voucherId": t["id"], "date": t["date"], "vno": t["vno"], "attachments": []}
        for it in items:
            bill = it.get("billNo") or f"bill-{it.get('billId')}"
            pdf = it.get("filePath") or ""
            png = it.get("imageUrl") or ""
            rec["attachments"].append({"billNo": bill, "pdf": pdf, "png": png, "billId": it.get("billId"), "savedAt": it.get("billSaveDate")})
        meta.append(rec)

    per_dir = os.path.join(STORE, PERIOD)
    os.makedirs(per_dir, exist_ok=True)
    total_files = 0
    for rec in meta:
        vdir = os.path.join(per_dir, rec["vno"].replace("/", "_"))
        os.makedirs(vdir, exist_ok=True)
        for att in rec["attachments"]:
            # 有 PDF 用 PDF，没有就退回扫描图 PNG（金蝶部分票据只有图片）
            if att["pdf"]:
                fn = f"{att['billNo']}.pdf"
                try:
                    dl(att["pdf"], os.path.join(vdir, fn))
                    att["pdfFile"] = fn
                    att["file"] = fn
                    total_files += 1
                except Exception as e:
                    print("  下载失败", fn, e)
            if att["png"]:
                fn = f"{att['billNo']}.png"
                try:
                    dl(att["png"], os.path.join(vdir, fn))
                    att["pngFile"] = fn
                    if not att.get("file"):
                        att["file"] = fn
                    total_files += 1
                except Exception as e:
                    print("  缩略图失败", fn, e)

    with open(os.path.join(per_dir, "meta.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False, indent=1)
    print(f"完成 {PERIOD}: 凭证 {len(meta)}，附件 {sum(len(m['attachments']) for m in meta)}，文件 {total_files}")
finally:
    d.quit()
