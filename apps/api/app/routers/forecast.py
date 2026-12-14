from datetime import date

from fastapi import APIRouter, Query
from pydantic import BaseModel

from app.deps import CurrentUser, DbSession
from app.services import forecast as service

router = APIRouter(prefix="/api/forecast", tags=["forecast"])


class ForecastEvent(BaseModel):
    date: date
    name: str
    key: str
    amount_cents: int  # signed, from the point of view of account_id
    account_id: int
    to_account_id: int | None
    kind: str  # bill | loan | savings | transfer | income
    source: str  # recurring | schedule | income
    late: bool


class ForecastAccount(BaseModel):
    account_id: int
    name: str
    balance_cents: int
    as_of: date | None
    lowest_cents: int
    lowest_on: date


class ForecastDay(BaseModel):
    date: date
    balance_cents: int


class ForecastOut(BaseModel):
    today: date
    end: date
    balance_cents: int
    as_of: date | None
    payday: date | None
    payday_name: str | None
    free_until: date
    free_cents: int
    accounts: list[ForecastAccount]
    events: list[ForecastEvent]
    daily: list[ForecastDay]


@router.get("", response_model=ForecastOut)
def forecast(
    user: CurrentUser, db: DbSession, days: int = Query(default=60, ge=7, le=120)
) -> ForecastOut:
    f = service.build(db, user.household_id, date.today(), days)
    return ForecastOut(
        today=f.today,
        end=f.end,
        balance_cents=f.balance_cents,
        as_of=f.as_of,
        payday=f.payday,
        payday_name=f.payday_name,
        free_until=f.free_until,
        free_cents=f.free_cents,
        accounts=[ForecastAccount(**vars(a)) for a in f.accounts],
        events=[
            ForecastEvent(
                date=e.day,
                name=e.name,
                key=e.key,
                amount_cents=e.amount_cents,
                account_id=e.account_id,
                to_account_id=e.to_account_id,
                kind=e.kind,
                source=e.source,
                late=e.late,
            )
            for e in f.events
        ],
        daily=[ForecastDay(date=d, balance_cents=c) for d, c in f.daily],
    )
