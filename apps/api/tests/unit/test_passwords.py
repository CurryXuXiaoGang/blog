from __future__ import annotations


async def test_passwords__hash_以argon2id开头() -> None:
    from app.core.auth.passwords import PasswordHasher

    hasher = PasswordHasher()
    hashed = await hasher.hash("abc12345")
    assert hashed.startswith("$argon2id$")


async def test_passwords__同一密码两次哈希不同() -> None:
    from app.core.auth.passwords import PasswordHasher

    hasher = PasswordHasher()
    h1 = await hasher.hash("abc12345")
    h2 = await hasher.hash("abc12345")
    assert h1 != h2


async def test_passwords__verify_正确密码为真() -> None:
    from app.core.auth.passwords import PasswordHasher

    hasher = PasswordHasher()
    hashed = await hasher.hash("abc12345")
    assert await hasher.verify("abc12345", hashed) is True


async def test_passwords__verify_错误密码为假() -> None:
    from app.core.auth.passwords import PasswordHasher

    hasher = PasswordHasher()
    hashed = await hasher.hash("abc12345")
    assert await hasher.verify("wrong", hashed) is False


async def test_passwords__burn_不抛异常() -> None:
    from app.core.auth.passwords import PasswordHasher

    hasher = PasswordHasher()
    await hasher.burn("abc12345")  # must not raise
