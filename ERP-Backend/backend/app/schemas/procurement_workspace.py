from pydantic import BaseModel


class ProcurementWorkspaceSummary(BaseModel):
    purchase_requisitions_total: int
    purchase_requisitions_draft: int
    purchase_requisitions_submitted: int
    purchase_requisitions_approved: int
    purchase_orders_open_pipeline: int
    purchase_receipts_posted: int
