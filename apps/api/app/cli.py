"""Admin commands: `uv run budget --help`."""

import getpass

import typer
from sqlalchemy import select

from app.db import SessionLocal
from app.models import User
from app.security import hash_password

app = typer.Typer(no_args_is_help=True)


@app.command()
def reset_password(username: str) -> None:
    """Set a new password for a user (if someone forgets theirs)."""
    password = getpass.getpass("New password: ")
    if len(password) < 8:
        raise typer.BadParameter("Password must be at least 8 characters")
    with SessionLocal() as db:
        user = db.scalar(select(User).where(User.username == username.lower()))
        if user is None:
            raise typer.BadParameter(f"No user {username!r}")
        user.password_hash = hash_password(password)
        db.commit()
    typer.echo("Password updated.")


@app.command()
def list_users() -> None:
    with SessionLocal() as db:
        for user in db.scalars(select(User).order_by(User.id)):
            typer.echo(f"{user.id}\t{user.username}\t{user.display_name}")


@app.command()
def backup(reason: str = "manual") -> None:
    """Take a database snapshot into <data dir>/backups (the HA app runs this before backups)."""
    from app.services.backup import checkpoint, create_backup

    info = create_backup(reason)
    checkpoint()
    typer.echo(f"Saved {info.name}")


if __name__ == "__main__":
    app()
