"""24h retention: what is deleted, and (more importantly) what must never be."""
from datetime import UTC, datetime, timedelta

from sqlalchemy import select, update

from app.models import AppSetting, GenerationTask, ImageAsset, UploadAsset
from app.services.maintenance import cleanup_expired_tasks
from tests.test_api import ctx, finish, login, new_client, upload  # noqa: F401
from tests.test_guest import guest_gen, visitor  # noqa: F401


async def gen(c, prompt="p", up=None):
    up = up or await upload(c)
    r = await c.post("/generations", json={"upload_id": up["id"], "prompt": prompt})
    assert r.status_code == 202, r.text
    return await finish(c, r.json()["id"])


async def age(app, task_id, hours=25):
    """Pretend the task completed `hours` ago."""
    async with app.state.session_factory() as s:
        await s.execute(
            update(GenerationTask)
            .where(GenerationTask.id == task_id)
            .values(completed_at=datetime.now(UTC) - timedelta(hours=hours))
        )
        await s.commit()


async def run(app, hours=24.0) -> int:
    return await cleanup_expired_tasks(app.state.session_factory, app.state.storage, hours)


async def exists(app, task_id) -> bool:
    async with app.state.session_factory() as s:
        return await s.get(GenerationTask, task_id) is not None


async def test_expired_private_task_is_deleted_with_its_files(ctx):
    _, app = ctx
    async with new_client(app) as bob:
        await login(bob, "bob")
        t = await gen(bob)
        async with app.state.session_factory() as s:
            keys = [i.storage_key for i in (await s.scalars(select(ImageAsset).where(ImageAsset.task_id == t["id"])))]
            in_key = (await s.get(UploadAsset, t["upload_id"])).storage_key
        assert keys and all(app.state.storage.resolve(k).exists() for k in keys)

        await age(app, t["id"])
        assert await run(app) == 1

        assert not await exists(app, t["id"])
        assert not any(app.state.storage.resolve(k).exists() for k in keys)  # result images are gone
        assert not app.state.storage.resolve(in_key).exists()  # so is the input nothing else uses
        assert (await bob.get(f"/generations/{t['id']}")).status_code == 404
        assert (await bob.get("/generations")).json()["total"] == 0


async def test_young_tasks_are_kept(ctx):
    _, app = ctx
    async with new_client(app) as bob:
        await login(bob, "bob")
        t = await gen(bob)
        await age(app, t["id"], hours=23)
        assert await run(app) == 0 and await exists(app, t["id"])


async def test_unfinished_tasks_are_never_deleted(ctx):
    _, app = ctx
    app.state.comfy.block.clear()  # the GPU job never finishes
    async with new_client(app) as bob:
        await login(bob, "bob")
        up = await upload(bob)
        tid = (await bob.post("/generations", json={"upload_id": up["id"], "prompt": "slow"})).json()["id"]
        async with app.state.session_factory() as s:  # even created long ago, with no completion time
            await s.execute(update(GenerationTask).where(GenerationTask.id == tid)
                            .values(created_at=datetime.now(UTC) - timedelta(hours=72)))
            await s.commit()
        assert await run(app) == 0 and await exists(app, tid)
        app.state.comfy.block.set()


async def test_public_works_are_exempt(ctx):
    admin, app = ctx
    async with visitor(app) as v:
        guest = await guest_gen(v)  # public automatically
    async with new_client(app) as bob:
        await login(bob, "bob")
        private = await gen(bob)
    await age(app, guest["id"], 100)
    await age(app, private["id"], 100)
    assert await run(app) == 1
    assert await exists(app, guest["id"]) and not await exists(app, private["id"])
    async with new_client(app) as anon:
        assert (await anon.get("/public/generations")).json()["total"] == 1


async def test_a_work_deleted_after_being_unpublished_follows_the_rule_again(ctx):
    admin, app = ctx
    async with visitor(app) as v:
        t = await guest_gen(v)
    await admin.put(f"/admin/generations/{t['id']}/public", json={"is_public": False})
    await age(app, t["id"])
    assert await run(app) == 1 and not await exists(app, t["id"])


async def test_admin_accounts_own_tasks_are_exempt(ctx):
    admin, app = ctx  # alice is the admin
    t = await gen(admin)
    await age(app, t["id"], 500)
    assert await run(app) == 0 and await exists(app, t["id"])


async def test_data_from_before_the_policy_is_kept(ctx):
    _, app = ctx
    async with new_client(app) as bob:
        await login(bob, "bob")
        old, new = await gen(bob, "made before"), await gen(bob, "made after")
    async with app.state.session_factory() as s:  # the policy "started" between the two
        row = await s.get(AppSetting, "retention_since")
        row.value = (datetime.now(UTC) - timedelta(hours=10)).isoformat()
        await s.execute(update(GenerationTask).where(GenerationTask.id == old["id"])
                        .values(created_at=datetime.now(UTC) - timedelta(hours=40)))
        await s.commit()
    await age(app, old["id"], 30)
    await age(app, new["id"], 30)
    assert await run(app) == 1
    assert await exists(app, old["id"]) and not await exists(app, new["id"])


async def test_without_a_recorded_start_nothing_is_deleted(ctx):
    _, app = ctx
    async with new_client(app) as bob:
        await login(bob, "bob")
        t = await gen(bob)
    await age(app, t["id"], 100)
    async with app.state.session_factory() as s:
        await s.delete(await s.get(AppSetting, "retention_since"))
        await s.commit()
    assert await run(app) == 0 and await exists(app, t["id"])


async def test_retention_can_be_switched_off(ctx):
    _, app = ctx
    async with new_client(app) as bob:
        await login(bob, "bob")
        t = await gen(bob)
    await age(app, t["id"], 100)
    assert await run(app, hours=0) == 0 and await exists(app, t["id"])


async def test_a_shared_original_survives_while_a_public_version_needs_it(ctx):
    """A private version expires, but the original is also the source of a public work: it must stay."""
    admin, app = ctx
    async with visitor(app) as v:
        pub = await guest_gen(v)
    async with app.state.session_factory() as s:  # a second, private version made from the same original
        base = await s.get(GenerationTask, pub["id"])
        s.add(GenerationTask(upload_id=base.upload_id, source_id=base.source_id, prompt="again", model="m",
                             generation_params=base.generation_params, status="failed", is_public=False,
                             guest_id=base.guest_id, completed_at=datetime.now(UTC) - timedelta(hours=30)))
        await s.commit()
    assert await run(app) == 1
    assert await exists(app, pub["id"])
    async with new_client(app) as anon:  # the public work still shows its original
        case = (await anon.get("/public/generations")).json()["items"][0]
        assert (await anon.get(case["source"]["url"].removeprefix("/api/v1"))).status_code == 200
