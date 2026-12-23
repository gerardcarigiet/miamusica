import os
import secrets
import sys
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path

# Isolate test database & storage BEFORE importing app modules
_TEST_STORAGE = tempfile.mkdtemp(prefix="miamusica_voucher_pytest_")
os.environ.setdefault("STORAGE_DIR", _TEST_STORAGE)

BACKEND_ROOT = Path(__file__).resolve().parent.parent
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

import pytest
from fastapi.testclient import TestClient
from sqlmodel import Session, select

from app.auth import create_access_token, get_password_hash
from app.database import engine, init_db
from app.main import app
from app.models import Family, User, VoucherCode

_SUPER_USER = f"vsuper_{secrets.token_hex(4)}"
_FAM_USER = f"vfam_{secrets.token_hex(4)}"


@pytest.fixture(scope="module")
def voucher_users():
    init_db()
    with Session(engine) as session:
        fam_normal = Family(name="GiftFam", slug=f"giftfam-{secrets.token_hex(3)}")
        session.add(fam_normal)
        session.commit()
        session.refresh(fam_normal)

        u_super = User(
            username=_SUPER_USER,
            hashed_password=get_password_hash("SuperPass123!"),
            role="admin",
            family_id=1,
        )
        u_fam = User(
            username=_FAM_USER,
            hashed_password=get_password_hash("FamPass123!"),
            role="admin",
            family_id=fam_normal.id,
            family_cloud=False,
        )
        session.add_all([u_super, u_fam])
        session.commit()
        session.refresh(u_super)
        session.refresh(u_fam)

        return {
            "super_username": u_super.username,
            "fam_username": u_fam.username,
            "fam_id": fam_normal.id,
        }


def test_voucher_full_lifecycle(voucher_users):
    super_token = create_access_token({"sub": voucher_users["super_username"]})
    fam_token = create_access_token({"sub": voucher_users["fam_username"]})

    with TestClient(app) as client:
        # 1. Non-superadmin cannot generate or list vouchers
        client.cookies.set("access_token", fam_token)
        assert client.post("/api/entitlements/admin/vouchers/generate", json={"count": 2}).status_code == 403
        assert client.get("/api/entitlements/admin/vouchers").status_code == 403

        # 2. Superadmin generates 3 partner vouchers
        client.cookies.set("access_token", super_token)
        gen_res = client.post(
            "/api/entitlements/admin/vouchers/generate",
            json={
                "count": 3,
                "months": 12,
                "prefix": "CDRETTER",
                "partner_slug": "plattenladen-chur",
                "label": "CD-Retter Box · Gründer-Edition",
            },
        )
        assert gen_res.status_code == 200
        gen_data = gen_res.json()
        assert gen_data["count"] == 3
        code = gen_data["vouchers"][0]["code"]
        assert code.startswith("CDRETTER-")
        assert f"?voucher={code}" in gen_data["vouchers"][0]["redeem_url"]

        # 3. Public preview works before redemption
        client.cookies.clear()
        prev_ok = client.get(f"/api/entitlements/voucher-preview/{code}")
        assert prev_ok.status_code == 200
        assert prev_ok.json()["valid"] is True
        assert prev_ok.json()["months"] == 12
        assert prev_ok.json()["partner_slug"] == "plattenladen-chur"

        prev_missing = client.get("/api/entitlements/voucher-preview/CDRETTER-NONE-0000")
        assert prev_missing.status_code == 200
        assert prev_missing.json()["valid"] is False
        assert prev_missing.json()["status"] == "not_found"

        # 4. Family user redeems voucher (case/whitespace tolerant)
        client.cookies.set("access_token", fam_token)
        red_res = client.post(
            "/api/entitlements/redeem-voucher",
            json={"code": f"  {code.lower()}  "},
        )
        assert red_res.status_code == 200
        red_data = red_res.json()
        assert red_data["status"] == "ok"
        assert red_data["months"] == 12
        assert "Allegra" in red_data["message"]

        # Verify Family Cloud entitlement was applied in DB
        with Session(engine) as session:
            u = session.exec(select(User).where(User.username == voucher_users["fam_username"])).first()
            fam = session.get(Family, voucher_users["fam_id"])
            assert u.family_cloud is True
            assert fam.plan == "family_cloud"

        # 5. Re-redeeming same code is blocked, preview shows redeemed
        red_again = client.post("/api/entitlements/redeem-voucher", json={"code": code})
        assert red_again.status_code == 400

        prev_used = client.get(f"/api/entitlements/voucher-preview/{code}")
        assert prev_used.status_code == 200
        assert prev_used.json()["valid"] is False
        assert prev_used.json()["status"] == "redeemed"

        # 6. Superadmin partner summary shows 1 redeemed, 2 open
        client.cookies.set("access_token", super_token)
        list_res = client.get("/api/entitlements/admin/vouchers?partner_slug=plattenladen-chur")
        assert list_res.status_code == 200
        list_data = list_res.json()
        assert list_data["total"] == 3
        assert list_data["redeemed_count"] == 1
        assert list_data["open_count"] == 2
        assert list_data["by_partner"][0]["partner_slug"] == "plattenladen-chur"


def test_expired_voucher_is_rejected(voucher_users):
    expired_code = f"CDRETTER-EXP-{secrets.token_hex(2).upper()}"
    with Session(engine) as session:
        session.add(
            VoucherCode(
                code=expired_code,
                months=12,
                expires_at=datetime.now(timezone.utc) - timedelta(days=1),
            )
        )
        session.commit()

    fam_token = create_access_token({"sub": voucher_users["fam_username"]})
    with TestClient(app) as client:
        prev = client.get(f"/api/entitlements/voucher-preview/{expired_code}")
        assert prev.status_code == 200
        assert prev.json()["valid"] is False
        assert prev.json()["status"] == "expired"

        client.cookies.set("access_token", fam_token)
        red = client.post("/api/entitlements/redeem-voucher", json={"code": expired_code})
        assert red.status_code == 400
