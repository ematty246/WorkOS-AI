
from typing import Annotated

from fastapi import Depends, HTTPException

from .auth import AuthenticatedUser, current_user


def require_owner(
    user: Annotated[
        AuthenticatedUser,
        Depends(current_user),
    ],
) -> AuthenticatedUser:

    if user.role != "owner":
        raise HTTPException(
            403,
            "Owner access required."
        )

    return user


def require_customer(
    user: Annotated[
        AuthenticatedUser,
        Depends(current_user),
    ],
) -> AuthenticatedUser:

    if user.role != "customer":
        raise HTTPException(
            403,
            "Customer access required."
        )

    return user
