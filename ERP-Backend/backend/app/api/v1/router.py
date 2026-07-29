from fastapi import APIRouter, Depends

from app.api.deps import commit_session_before_response
from app.api.v1 import (
    accounting_setup,
    admin,
    admin_auth,
    admin_backups,
    admin_management,
    admin_tables,
    auth,
    authorization,
    bom,
    checks,
    client_errors,
    ebelge,
    ebelge_admin,
    exchange_rates,
    gl_accounts,
    health,
    material_groups,
    material_suppliers,
    materials,
    partners,
    pos,
    procurement_workspace,
    production_orders,
    work_centers,
    purchase_orders,
    purchase_receipts,
    purchase_requisitions,
    registrations,
    sales_deliveries,
    sales_hub_kpi,
    sales_invoices,
    sales_orders,
    sales_packages,
    sales_reports,
    sales_settings,
    stock,
    support,
    tenant_support_sessions,
    tenants,
    warehouses,
    uom_conversions,
    units_of_measure,
    users,
    vat_rates,
    voucher_entries,
    withholding_codes,
)

api_v1_router = APIRouter(prefix="/api/v1")

# Yazma uçlarında oturumu yanıt gönderilmeden ÖNCE commit etmek için (read-after-write
# yarışını önler). scope="function" → teardown yanıttan önce çalışır. Bkz. deps.py.
_commit_before_response = [Depends(commit_session_before_response, scope="function")]

api_v1_router.include_router(health.router, tags=["Health"])
api_v1_router.include_router(auth.router, prefix="/auth", tags=["Auth"])
api_v1_router.include_router(admin_auth.router, prefix="/admin/auth", tags=["Admin auth"])
api_v1_router.include_router(admin_management.router, prefix="/admin", tags=["Admin management"])
api_v1_router.include_router(admin.router, prefix="/admin", tags=["Admin"])
api_v1_router.include_router(admin_tables.router, prefix="/admin", tags=["Admin tables"])
api_v1_router.include_router(admin_backups.router, prefix="/admin/backups", tags=["Admin backups"])
api_v1_router.include_router(support.router, prefix="/admin", tags=["Admin support"])
api_v1_router.include_router(ebelge_admin.router, prefix="/admin", tags=["Admin e-Belge"])
api_v1_router.include_router(ebelge.router, prefix="/ebelge", tags=["e-Belge"])
api_v1_router.include_router(registrations.router, prefix="/registrations", tags=["Registrations"])
api_v1_router.include_router(tenants.router, prefix="/tenants", tags=["Tenants"])
api_v1_router.include_router(users.router, prefix="/users", tags=["Users"])
api_v1_router.include_router(
    client_errors.router, prefix="/client-errors", tags=["Client errors"],
)
api_v1_router.include_router(
    tenant_support_sessions.router, prefix="/support-sessions", tags=["Support transparency"],
)
api_v1_router.include_router(authorization.router, prefix="/authorization", tags=["Authorization"])
api_v1_router.include_router(partners.router, prefix="/partners", tags=["Partners"])
api_v1_router.include_router(
    material_groups.router, prefix="/material-groups", tags=["Material groups"],
)
api_v1_router.include_router(
    units_of_measure.router, prefix="/units-of-measure", tags=["Units of measure"],
)
api_v1_router.include_router(
    uom_conversions.router, prefix="/uom-conversions", tags=["UoM conversions"],
)
api_v1_router.include_router(material_suppliers.router, prefix="/materials", tags=["Material suppliers"])
api_v1_router.include_router(materials.router, prefix="/materials", tags=["Materials"])
api_v1_router.include_router(bom.router, prefix="/bom", tags=["BOM"])
api_v1_router.include_router(checks.router, prefix="/checks", tags=["Checks"])
api_v1_router.include_router(pos.router, prefix="/pos", tags=["POS"])
api_v1_router.include_router(
    work_centers.router,
    prefix="/production/work-centers",
    tags=["Production"],
)
api_v1_router.include_router(
    production_orders.router,
    prefix="/production",
    tags=["Production"],
)
api_v1_router.include_router(stock.router, prefix="/stock", tags=["Stock"])
api_v1_router.include_router(exchange_rates.router, prefix="/exchange-rates", tags=["Exchange rates"])
api_v1_router.include_router(warehouses.router, prefix="/warehouses", tags=["Warehouses"])
api_v1_router.include_router(
    purchase_receipts.router, prefix="/purchase-receipts", tags=["Purchase receipts"],
)
api_v1_router.include_router(
    purchase_orders.router, prefix="/purchase-orders", tags=["Purchase orders"],
)
api_v1_router.include_router(
    purchase_requisitions.router, prefix="/purchase-requisitions", tags=["Purchase requisitions"],
)
api_v1_router.include_router(
    procurement_workspace.router, prefix="/procurement", tags=["Procurement workspace"],
)
api_v1_router.include_router(
    sales_settings.router, prefix="/sales/settings", tags=["Sales settings"],
    dependencies=_commit_before_response,
)
api_v1_router.include_router(
    sales_hub_kpi.router, prefix="/sales", tags=["Sales hub"],
    dependencies=_commit_before_response,
)
api_v1_router.include_router(
    sales_orders.router, prefix="/sales/orders", tags=["Sales orders"],
    dependencies=_commit_before_response,
)
api_v1_router.include_router(
    sales_packages.router, prefix="/sales/packages", tags=["Sales packages"],
    dependencies=_commit_before_response,
)
api_v1_router.include_router(
    sales_reports.router, prefix="/sales/reports", tags=["Sales reports"],
    dependencies=_commit_before_response,
)
api_v1_router.include_router(
    sales_deliveries.router, prefix="/sales/deliveries", tags=["Sales deliveries"],
    dependencies=_commit_before_response,
)
api_v1_router.include_router(
    sales_invoices.router, prefix="/sales/invoices", tags=["Sales invoices"],
    dependencies=_commit_before_response,
)
api_v1_router.include_router(
    accounting_setup.router, prefix="/accounting", tags=["Accounting setup"],
)
api_v1_router.include_router(gl_accounts.router, prefix="/gl-accounts", tags=["GL accounts"])
api_v1_router.include_router(
    voucher_entries.router, prefix="/voucher-entries", tags=["Voucher entries"],
)
api_v1_router.include_router(vat_rates.router, prefix="/vat-rates", tags=["VAT rates"])
api_v1_router.include_router(
    withholding_codes.router, prefix="/withholding-codes", tags=["Withholding codes"],
)
