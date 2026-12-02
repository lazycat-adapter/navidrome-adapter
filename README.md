# Navidrome 懒猫微服适配器

Navidrome 是一款开源、轻量级的自托管音乐流媒体服务器。本仓库为懒猫微服应用 `cloud.lazycat.app.navidrome` 生成安装包。音乐扫描、网页播放器和 Subsonic API 由 [Navidrome](https://github.com/navidrome/navidrome) 提供。

## 首次使用

1. 把音乐文件放入自己网盘的 `Music` 文件夹，等待 Navidrome 扫描，或在管理页面手动扫描音乐库。
2. 在微服中打开 Navidrome，按提示创建当前实例的第一个管理员。登录成功后微服会记住凭据，修改密码成功后也会更新。
3. 在网页中浏览或播放音乐。使用 Subsonic 客户端时，填写当前实例的访问地址和 Navidrome 账号。

艺人、歌单和电台的封面上传，以及歌单 M3U 导出，支持在本地文件与懒猫网盘之间选择。歌曲和专辑仍使用 Navidrome 原生的 HTTP 下载。

每个微服用户拥有独立实例。数据库、账号、歌单和收藏保存在实例的 `/lzcapp/var/navidrome`，挂载为容器的 `/data`。音乐文件来自 `/lzcapp/run/mnt/home/Music`，在容器内为 `/music`。备份或迁移时请保留实例数据和原始音乐文件。

## 自动更新与送审

工作流每天北京时间 12:31 检查上游稳定版 `vX.Y.Z`。通过适配测试后，发现新版时会解析 `docker.io/deluan/navidrome:<版本>` 的 Linux amd64 镜像并转存懒猫仓库，构建 LPK，使用该版本的 GitHub Release 说明提交官方商店审核。正式运行将版本、镜像及审核状态回写到仓库，并在 GitHub Releases 中提供 LPK。商店审核结果以开发者平台为准。

推送适配配置时只运行检查。手动运行入口为 **Actions → Update Navidrome for LazyCat → Run workflow**，默认勾选 `dry-run`。首次正式送审应先在目标微服上验证安装、账号登录和音乐播放，再取消勾选 `dry-run`。修复已拒绝的源版本后，可同时勾选 `retry-rejected`。如果需要提交适配层的新修订，可改选 `force-rebuild`。两个重试选项互斥。

工作流使用组织 Secret `LZC_API_TOKEN`。该 Secret 须授权给本仓库，且其开发者账号需要此应用的协作者权限。应用沿用已有商店档案。正式流程需要写入仓库内容以记录提交状态和生成 Release。

## 本地验证

在仓库根目录运行。Python 检查使用 PyYAML，JavaScript 测试使用 Node.js。

```bash
python3 scripts/verify_package.py
python3 -m unittest discover -s tests -p 'test_*.py'
node --test tests/*.test.*
lazycat-action run --operation check --config lazycat-action.yml --dry-run
lzc-cli project build
```
