# NC Studio V0.6.1 · 平台验证版（本地螺纹修订）

O1002 提供三维外螺纹示意与逐刀回放。尺寸测量使用外径包络，示意牙型不可用于实机校验。

从公开 v0.5.0 的 537230d 开发。国产目标因资料缺口尚未验收。离线使用，请先阅读[操作说明](docs/V0.6-简体中文.md)、[资料核验](docs/V0.6-资料核验.md)和[兼容矩阵](docs/V0.6-兼容矩阵.csv)。本地构建请用 PowerShell 7 执行 build-win.ps1。

## 上一版公开发布记录

以下下载和测试结果仅适用于 V0.5.0。

**在 Windows 11 上离线练习 G 代码、车削和铣削，追溯加工误差，复核每一项得分。**

[下载 V0.5.0](https://github.com/LoveGrapejelly147/NC-Studio/releases/tag/v0.5.0) · [使用手册](docs/V0.5-简体中文.md) · [课堂算例](docs/lessons/results.csv) · [提交问题](https://github.com/LoveGrapejelly147/NC-Studio/issues) · [GPL-3.0-or-later](LICENSE)

![简体中文首页，阶梯轴与板件通槽两门课程以及示例工程](docs/screenshots/home.png)

## 开始使用

| Windows 11 x64 | 操作 |
|---|---|
| [中文安装程序](https://github.com/LoveGrapejelly147/NC-Studio/releases/download/v0.5.0/NC-Studio-0.5.0-win-x64-setup.exe) | 运行安装向导，确认本地可写目录。已有文件夹会提示另选新路径。 |
| [免安装 ZIP](https://github.com/LoveGrapejelly147/NC-Studio/releases/download/v0.5.0/NC-Studio-0.5.0-win-x64-zh-CN-portable.zip) | 完整解压后双击 `免安装版\数控实训室.exe`。 |

两个 Windows 构建均未签名。请将 `Get-FileHash` 得出的 SHA-256 与[发布清单](https://github.com/LoveGrapejelly147/NC-Studio/releases/download/v0.5.0/SHA256SUMS.txt)核对。软件用于仿真教学，不连接真实机床。上机前请独立审核工艺、程序、装夹和安全条件。

## 试一遍误差追溯

打开首页的 **L01 阶梯轴**，选择“分步练习”。展开“调整教学参数”，保留题目默认的目标外径 30 mm。先试程序 X32、等效直径偏置 0，再试 X30、偏置 +2 mm。

进入实操，在实训栏上电、回参考点并核对装夹。完成对刀后，切回 MEM 从头运行。返回课堂测量、交卷，再进入“对照重算”。两个工件都测出 Ø32，但单独还原一个因素就能看出来源。

| 程序 X32，偏置 0 | 程序 X30，偏置 +2 mm |
|---|---|
| ![复盘高亮程序值](docs/screenshots/L-A-source.png) | ![复盘高亮等效直径偏置](docs/screenshots/L-B-source.png) |
| 恢复程序后为 Ø30 | 恢复偏置后为 Ø30 |

教学等效偏置表示直径方向的合成影响，不能直接填入实机磨损表。第二门课 **M01 板件通槽** 可在固定板料的条件下比较 G54 零点变化与下刀深度。

## 教学功能和边界

- **教师**可编辑题图标注、毛坯描述、工序、刀具范围、公差、提示和评分权重。题目按版本保存，已有答卷保留当时的规则和初始快照。
- **学生**可选择演示、分步练习或独立考核，提交后查看扣分证据、定位源行、在副本上重算并导出中文报告。
- 随附 [L01 题包](docs/lessons/L01练习包.json) 与 [M01 题包](docs/lessons/M01练习包.json)，导入同机型课堂可生成独立副本。自动判分面向这两个标准课例的指定截面。考核隐藏提示和参考方案，不提供监考功能。
- 规则、测量和评分在本地完成。可选讲解接口默认关闭，当前未附带或连接 Qwen 模型。

## 从源码构建

推荐 Windows 11 x64、PowerShell 7、Node.js 24、npm 11 和 Git。第一次运行需要下载构建依赖。请在仓库根目录执行。

```powershell
pwsh -File .\build-win.ps1
```

脚本按锁文件准备依赖，运行类型检查、ESLint 和 Vitest，并在 `dist` 生成本地安装包。已有同名安装包时请先归档。准备好依赖后，也可用 `npm run dev` 启动开发版，或用 `npm run test:coverage` 复核测试覆盖率。

V0.5.0 本地验收通过 580 项自动化测试、八组车铣算例和 24 次对照重算。另测了安装向导、卸载保护和免安装版。**尚待验证**的环境包括断网且从未安装 Node.js 的独立 Windows 11 系统，以及原版和教学版在默认路径下的并存与卸载。

## 来源与许可

本项目基于 Ismael Figueiredo 的 [CNC Simulator v0.23.0](https://github.com/ismael-figueiredo/cnc-simulator/tree/0c30eca35b4b492fc6e0a3ed63b16216d58d3fe0) 开发，沿用 [GNU GPL 第 3 版或以后版本](LICENSE)。原作版权 © 2026 Ismael Figueiredo。教学版增加中文本地化、实训机型、课堂评分、偏差追溯和 Windows 安装保护，独立维护版本与发布包。

[贡献指南](CONTRIBUTING.md) · [版本记录](CHANGELOG.md) · [上游英文说明](README.upstream.md) · [上游葡萄牙语说明](README.pt-BR.md)

NC Studio is an offline Simplified Chinese CNC training simulator for Windows 11 x64, derived from CNC Simulator. It includes turning and milling lessons, toolpath simulation, measurement, and reproducible grading.
