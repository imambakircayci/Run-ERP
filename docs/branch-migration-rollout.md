# Şube (branch) genişlemesi — migration ve yayılım sırası

1. **Backend deploy + tenant şema senkronu**  
   `tenant_schema_sync_service` (veya eşdeğer migration) çalıştırılır: `branches` genişletmesi, `partner_branches` / `material_branches`, `all_branches` kolonları, `warehouses.branch_id` NOT NULL backfill, kasa/banka `branch_id` backfill, junction tohumları.

2. **API sözleşmeleri**  
   Partner ve malzeme create/update/list için `all_branches` + `branch_ids`; depo create için zorunlu `branch_id`; kasa/banka create için zorunlu `branch_id`; fiş taslağında kasa/banka satırlarının header `branch_id` ile uyumu.

3. **Frontend deploy**  
   Şube yönetimi ekranı, ortak `BranchScopeFields`, cari/malzeme/paket formları, depo/mal kabul (şube → depo filtresi; yeni girişlerde **Stoka işle** ile `POST /purchase-receipts/direct-post`), fiş girişi (şubeye göre kasa/banka listesi), kasa/banka tanım ekranları.

4. **Yetki / menü**  
   Backend authorization kataloğunda `dashboard-accounting-branches` route’unun tanımlı olduğundan emin olun; gerekirse tenant bazlı izin yeniden yayınlanır.

5. **Regresyon**  
   Mevcut tenant’ta: en az bir şube (Merkez), merkez depo `branch_id` dolu, eski fişler; yeni taslakta şube–kasa/banka uyumu; stok hareketi ve mal kabulün seçilen depo şubesi ile tutarlılığı kontrol edilir. Eski mal kabul **taslak** kayıtları varsa geçmiş listeden hâlâ **Post et** ile tamamlanabilir; yeni kullanıcı akışı doğrudan stoka işler.

**Not:** UI’da “banka şubesi” (`branch_name`) ile ERP şube (`branch_id`) ayrı kavramlardır; kullanıcı metinlerinde karışıklığı önleyin.
