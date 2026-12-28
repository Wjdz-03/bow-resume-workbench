from typing import Any, Literal, Optional
from uuid import uuid4

from fastapi import APIRouter, Body, Depends, HTTPException, Query
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from app.api.deps import WorkspaceContext, get_workspace
from app.db.repositories.claims import ClaimRepository
from app.schemas.claims import ClaimRecord
from app.services.asu_io import export_ledger_json, import_ledger_json
from app.services.gate_validator import validate_claim_ledger_dict

router = APIRouter(prefix="/api", tags=["claims"])


class _ClaimWritePayload(ClaimRecord):
    id: str = ""


class ImportLedgerRequest(BaseModel):
    payload: dict[str, Any]
    mode: Literal["merge", "replace"] = "merge"


@router.get("/claims", response_model=list[ClaimRecord])
def list_claims(
    category: Optional[str] = Query(default=None),
    status: Optional[str] = Query(default=None),
    q: Optional[str] = Query(default=None),
    ws: WorkspaceContext = Depends(get_workspace),
) -> list[ClaimRecord]:
    return ClaimRepository(ws.active_db()).list_all(
        category=category, status=status, query=q
    )


@router.post("/claims", response_model=ClaimRecord, status_code=201)
def create_claim(
    body: _ClaimWritePayload, ws: WorkspaceContext = Depends(get_workspace)
) -> ClaimRecord:
    claim_id = body.id.strip() or f"claim-{uuid4().hex[:8]}"
    claim = ClaimRecord.model_validate({**body.model_dump(), "id": claim_id})
    return ClaimRepository(ws.active_db()).upsert(claim)


@router.post("/claims/validate")
def validate_claims(
    payload: Optional[dict[str, Any]] = Body(default=None),
    ws: WorkspaceContext = Depends(get_workspace),
) -> dict[str, Any]:
    target = (
        payload
        if payload is not None
        else export_ledger_json(ClaimRepository(ws.active_db()).list_all())
    )
    errors = validate_claim_ledger_dict(target)
    return {"valid": len(errors) == 0, "errors": errors}


@router.put("/claims/{claim_id}", response_model=ClaimRecord)
def update_claim(
    claim_id: str,
    body: _ClaimWritePayload,
    ws: WorkspaceContext = Depends(get_workspace),
) -> ClaimRecord:
    claim = ClaimRecord.model_validate({**body.model_dump(), "id": claim_id})
    return ClaimRepository(ws.active_db()).upsert(claim)


@router.delete("/claims/{claim_id}")
def delete_claim(
    claim_id: str, ws: WorkspaceContext = Depends(get_workspace)
) -> dict[str, bool]:
    deleted = ClaimRepository(ws.active_db()).delete(claim_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Claim not found")
    return {"deleted": True}


@router.get("/claims/{claim_id}/references")
def get_claim_references(
    claim_id: str, ws: WorkspaceContext = Depends(get_workspace)
) -> dict[str, Any]:
    refs = ClaimRepository(ws.active_db()).find_references(claim_id)
    return {"claim_id": claim_id, "references": refs}


@router.get("/io/export-ledger")
def export_ledger(ws: WorkspaceContext = Depends(get_workspace)) -> dict[str, Any]:
    claims = ClaimRepository(ws.active_db()).list_all()
    return export_ledger_json(claims)


@router.post("/io/import-ledger")
def import_ledger(
    req: ImportLedgerRequest, ws: WorkspaceContext = Depends(get_workspace)
) -> Any:
    claims, errors = import_ledger_json(req.payload)
    if errors:
        return JSONResponse(
            status_code=422,
            content={"detail": "Claim 账本校验失败", "errors": errors},
        )

    db = ws.active_db()
    repo = ClaimRepository(db)
    imported = [repo.upsert(claim) for claim in claims]
    if req.mode == "replace":
        keep_ids = {claim.id for claim in claims}
        existing = repo.list_all()
        for item in existing:
            if item.id not in keep_ids:
                repo.delete(item.id)

    return {
        "imported_count": len(imported),
        "claims": [claim.model_dump(mode="json") for claim in imported],
    }
