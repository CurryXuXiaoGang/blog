# Verification: add-post-review

## Implementation Evidence

### 卡住的后端测试

**现象**：2027-01-01 约 14:46 起的一份后端测试（合并 804567f4 之后的第二组：test_migrations、test_agent_drafts、test_review_submit、test_review_account_deleted、test_review_decide、test_review_privacy）不再往前走，16:20 由实施会话停掉，结果作废。停的时候没有留下停在哪条测试的记录。停之前的数据库快照：注销通知在等作者名单行的排它锁；拿着这一行共享锁的事务停在 `idle in transaction`，没有在等锁。

**原因（已重现）**：是测试自己锁住自己，不是产品代码。`test_作者注销时删除审核记录__没有记录可删时不算通过` 的旧写法在站长「通过」的请求里等注销通知做完；合并后这个请求已经拿着名单行，注销要等这一行，请求又在等注销。其中一半的等待在 Python 里，数据库看不到环，死锁检测不会结束它。
- 重现：把旧写法（9324dbf6 的版本）放回合并后的代码，只跑这一条，上限 40 秒。结果同样卡住，数据库里是同样的两句 SQL，到 40 秒由 faulthandler 结束。
- 现在的写法直接删掉那一行，不再等另一个请求（6fc5bc47）。

**产品代码**：逐个核对了提交、撤回、保存、通过、退回、退出、注销通知等动作的加锁次序，表在 design D16。没有环，也没有哪个动作拿着锁等另一个请求。没有查出要改的产品代码。

**以后卡住会自己失败**：
- `tests/integration/overlap.py` 的 `overlapped` 加了 30 秒上限，超时就取消全部请求并失败（6c2ff08c）。
- 「通过、退回与注销」「通过、退回与退出」「提交与退出」「提交与注销」的两种先后都经过它。
- 证明：临时让「注销与通过同时到达」互相等，站长在前的那条在 30.12 秒失败，写着 `the requests wait for each other: not done after 30 seconds`；另一种先后照常通过。临时改动已去掉。
- 每条后端测试命令都带 `-o faulthandler_timeout=150 -o faulthandler_exit_on_timeout=true`。没有写进仓库的 pytest 配置。

**加上限后重跑**：全部 15 个用到 `overlapped` 的测试文件，分两组：306 passed；336 passed。没有失败，没有跳过。

**那一组有没有完整重跑过**：有。最终代码（a1bc44da）上六个文件都完整跑过并通过：test_migrations 16 项、test_agent_drafts 78 项、test_review_submit 44 项、test_review_account_deleted 19 项、test_review_decide 92 项、test_review_privacy 5 项，共 254 项。

**没查到的**：Task 4 有一次 1264 项跑了 37 分 22 秒。它最后全部通过，自己锁住自己的测试不会自己结束，所以不是同一个原因。真正的原因没有查到。
