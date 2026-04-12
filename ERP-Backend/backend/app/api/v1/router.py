from fastapi import APIRouter

from app.api.v1 import (
    accounting_postings,
    accounting_setup,
    admin,
    auth,
    authorization,
    bom,
    fi_documents,
    gl_accounts,
    health,
    licenses,
    material_groups,
    material_suppliers,
    materials,
    partners,
    purchase_orders,
    purchase_receipts,
    registrations,
    stock,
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

api_v1_router.include_router(health.router, tags=["Health"])
api_v1_router.include_router(auth.router, prefix="/auth", tags=["Auth"])
api_v1_router.include_router(admin.router, prefix="/admin", tags=["Admin"])
api_v1_router.include_router(registrations.router, prefix="/registrations", tags=["Registrations"])
api_v1_router.include_router(tenants.router, prefix="/tenants", tags=["Tenants"])
api_v1_router.include_router(users.router, prefix="/users", tags=["Users"])
api_v1_router.include_router(authorization.router, prefix="/authorization", tags=["Authorization"])
api_v1_router.include_router(licenses.router, prefix="/licenses", tags=["Licenses"])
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
api_v1_router.include_router(stock.router, prefix="/stock", tags=["Stock"])
api_v1_router.include_router(warehouses.router, prefix="/warehouses", tags=["Warehouses"])
api_v1_router.include_router(
    purchase_receipts.router, prefix="/purchase-receipts", tags=["Purchase receipts"],
)
api_v1_router.include_router(
    purchase_orders.router, prefix="/purchase-orders", tags=["Purchase orders"],
)
api_v1_router.include_router(gl_accounts.router, prefix="/gl-accounts", tags=["GL accounts"])
api_v1_router.include_router(
    accounting_setup.router, prefix="/accounting", tags=["Accounting setup"],
)
api_v1_router.include_router(fi_documents.router, prefix="/fi-documents", tags=["FI documents"])
api_v1_router.include_router(
    voucher_entries.router, prefix="/voucher-entries", tags=["Voucher entries"],
)
api_v1_router.include_router(
    accounting_postings.router, prefix="/accounting/postings", tags=["Accounting postings"],
)
api_v1_router.include_router(vat_rates.router, prefix="/vat-rates", tags=["VAT rates"])
api_v1_router.include_router(
    withholding_codes.router, prefix="/withholding-codes", tags=["Withholding codes"],
)
