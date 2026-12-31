# 离线样件与独立复算

从 [P7 预发布页](https://github.com/LoveGrapejelly147/NC-Studio/releases/tag/v0.7.0-p7) 下载 CAM 样件包，按发布页 SHA-256 核对后完整解压。直接打开双面余壁.html 或去料对照.html 即可浏览。包内包含故意改动的 NC、超程与干涉示例，禁止上机。

## 在本地重新生成

以下 PowerShell 7 命令假设解压后的教学样件目录在仓库根目录下的 CAM 文件夹中。需要 Node.js 24，无需安装应用。使用全新的输出目录，在仓库根目录运行。

```powershell
New-Item -ItemType Directory -Path ./replay
Copy-Item -LiteralPath ./CAM/教学样件 -Destination ./replay -Recurse
node ./scripts/cam-lab/grid-audit.mjs ./replay
node ./scripts/cam-lab/solid-audit.mjs ./replay
node ./scripts/cam-lab/transfer-audit.mjs ./replay
node ./scripts/cam-lab/viewer.mjs ./replay
node ./scripts/cam-lab/wall-viewer.mjs ./replay
```

脚本只适配随本次发布提供的固定教学样件。grid.json 核对网格编码、阶段偏差、导出文件与摘要。geometry.json 从计划和磁盘程序独立重算 42 份报告的 229 对阶段。transfer.json 按材料位置对齐两次装夹并重算四组双面样件。输出已存在时停止写入。请勿用这些样件验算脚本判断其他程序的安全性。

单面页分别显示每次装夹的刀路和切深。双面页采用首面实际回读去量，可以切换第二面的计划和文件。网格未覆盖的细节、真实钻尖与装夹可靠性不在此处验证。
