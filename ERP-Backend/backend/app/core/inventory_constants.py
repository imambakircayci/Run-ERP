"""Malzeme / envanter sabitleri (DB string değerleri ile uyumlu)."""


class MaterialType:
    RAW_MATERIAL = "raw_material"
    SEMI_FINISHED = "semi_finished"
    FINISHED_GOOD = "finished_good"
    TRADING_GOOD = "trading_good"
    SERVICE = "service"


class ProcurementType:
    PURCHASE = "purchase"
    PRODUCTION = "production"
    BOTH = "both"
    NONE = "none"
