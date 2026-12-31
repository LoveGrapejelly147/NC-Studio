# NC-Studio 数控实训室 · V0.7.0 P7 开发预览

在 Windows 上离线练习车削和铣削。导入 DXF 后，可选择特征、安排工序、模拟去料，再从磁盘回读 NC。P7 支持同一块板绕 X 翻面一次，可以逐孔查看两面加工后剩下的壁厚。

**仅限离线教学，禁止实机使用。** P7 为未签名的预发布版本。整版验收、独立无 Node.js 环境验证与教师试课尚未完成。[上一稳定版 V0.6.1](https://github.com/LoveGrapejelly147/NC-Studio/releases/tag/v0.6.1) 仍可下载。

**[下载中文安装包](https://github.com/LoveGrapejelly147/NC-Studio/releases/download/v0.7.0-p7/NC-Studio-0.7.0-P7-win-x64-setup.exe)** · **[下载免安装 ZIP](https://github.com/LoveGrapejelly147/NC-Studio/releases/download/v0.7.0-p7/NC-Studio-0.7.0-P7-win-x64-zh-CN-portable.zip)** · [教学样件与离线对照页](https://github.com/LoveGrapejelly147/NC-Studio/releases/download/v0.7.0-p7/NC-Studio-0.7.0-P7-CAM.zip) · [全部预发布文件](https://github.com/LoveGrapejelly147/NC-Studio/releases/tag/v0.7.0-p7)

[CAD / CAM 操作说明](docs/V0.7-简体中文.md) · [复核样件](scripts/cam-lab/README.md) · [课堂说明](docs/V0.6-简体中文.md) · [兼容矩阵](docs/V0.6-兼容矩阵.csv) · [资料核验](docs/V0.6-资料核验.md) · [历史版本](https://github.com/LoveGrapejelly147/NC-Studio/releases) · [反馈问题](https://github.com/LoveGrapejelly147/NC-Studio/issues)

![双面余壁与钻孔工序的磁盘回读结果](docs/screenshots/cam-p7-walls.png)

## 试做一块双面孔槽板

1. 打开 **CAD / CAM → M01 孔槽板**，原图单位选毫米，确认 T4，生成、导出并回读首面 NC。
2. 点 **保留实测并翻面**，把 G54 改为顶面左下。保留 H47 深度 6，依次设 H59、H71、H83 深度为 13.999、8、10 mm，重新确认 T4。
3. 生成后点 **首次贯通**。在第七阶段，H71 恰好接通。第八阶段，H83 的两侧切深合计超过板厚 2 mm，重叠去量只计算一次。查看 **定位最薄壁**，H59 的教学网格余壁为 0.001 mm。
4. 两次装夹各自生成一份 NC。重开双面工程后要重新选择首面文件核对摘要。也可将教学样件 ZIP 完整解压，直接打开双面余壁.html 或去料对照.html。

## 安装与升级

| Windows 11 x64 简体中文版 | 使用方法 |
| --- | --- |
| [安装程序](https://github.com/LoveGrapejelly147/NC-Studio/releases/download/v0.7.0-p7/NC-Studio-0.7.0-P7-win-x64-setup.exe) | 打开向导，选择简体中文和新的可写目录。已有目录会提示另选路径。安装后打开目录中的 `数控实训室.exe`。 |
| [免安装版](https://github.com/LoveGrapejelly147/NC-Studio/releases/download/v0.7.0-p7/NC-Studio-0.7.0-P7-win-x64-zh-CN-portable.zip) | 解压整个 ZIP，再双击 `数控实训室.exe`。不要单独移动主程序。 |

两个 Windows 包均未签名。下载后，在文件所在目录用 PowerShell 核对 [SHA-256 清单](https://github.com/LoveGrapejelly147/NC-Studio/releases/download/v0.7.0-p7/SHA256SUMS.txt)。只需执行与你所下载文件对应的一行。

```powershell
Get-FileHash -Algorithm SHA256 .\NC-Studio-0.7.0-P7-win-x64-setup.exe
Get-FileHash -Algorithm SHA256 .\NC-Studio-0.7.0-P7-win-x64-zh-CN-portable.zip
```

从旧版本升级时，先备份工程和关联的 `.nc` 文件，导出题包与答卷。安装版和免安装版默认共用当前 Windows 账户的设置、历史和恢复数据。请为新版另选目录。

## 车削与课堂功能

![O1002 螺纹轴及第 13 刀加工参数](docs/screenshots/o1002-pass-13.png)

### 追溯 O1002 螺纹轴

1. 打开示例工程 **O1002**，在 **实训 → 螺纹刀路** 中依次选择第 1、5、13 刀。观察螺旋槽逐渐变深。示例导程为 2.5 mm，有效长度为 22 mm。
2. 切到侧视图，分别点选牙顶、牙侧和牙底。未被螺纹刀切到的牙顶可追溯到第 18 行的 T2，牙侧和牙底可追溯到第 47 行的 T5。
3. 对比第 12、13 刀。两刀的编程直径都是 16.933 mm，末刀没有新增去料，因此回放到第 13 刀时，牙底仍能定位到第 12 刀。

![侧视图中点选牙底，追踪面板定位到第 47 行的第 12 刀](docs/screenshots/o1002-trace.png)

### 比较同一段程序在不同配置中的结果

在 **L01 阶梯轴** 中打开 **比较控制器**，选择 M80 List 2，检查第 4 行的 G95，再切到 List 3 对照。点击差异条目的行列号可返回源码。预览使用当前编辑内容，选择 **建立副本** 后可另存工程，原工程和成绩保留。

![L01 控制器比较窗口列出当前教学配置中的指令差异和待核实项](docs/screenshots/controller-compare.png)

> **仅用于离线教学。** 比较结果限于应用内的教学配置。GSK 980TDi、GSK 980MDi、HNC-808D 尚缺对应版本与选件资料，相关仿真和评分未开放。外螺纹图形用于教学演示，不能用于实际牙型公差检验。请勿用仿真结果直接驱动机床。

## 课堂练习与评分

打开首页的 **L01 阶梯轴**，选择“分步练习”。展开“调整教学参数”，保留题目默认的目标外径 30 mm。先试程序 X32、等效直径偏置 0，再试 X30、偏置 +2 mm。

进入实操，在实训栏上电、回参考点并核对装夹。完成对刀后，切回 MEM 从头运行。返回课堂测量、交卷，再进入“对照重算”。两个工件都测出 Ø32，但单独还原一个因素就能看出来源。

| 程序 X32，偏置 0 | 程序 X30，偏置 +2 mm |
|---|---|
| ![复盘高亮程序值](docs/screenshots/L-A-source.png) | ![复盘高亮等效直径偏置](docs/screenshots/L-B-source.png) |
| 恢复程序后为 Ø30 | 恢复偏置后为 Ø30 |

教学等效偏置表示直径方向的合成影响，不能直接填入实机磨损表。第二门课 **M01 板件通槽** 可在固定板料的条件下比较 G54 零点变化与下刀深度。

### 教师和学生

- **教师**可编辑题图标注、毛坯描述、工序、刀具范围、公差、提示和评分权重。题目按版本保存，已有答卷保留当时的规则和初始快照。
- **学生**可选择演示、分步练习或独立考核，提交后查看扣分证据、定位源行、在副本上重算并导出中文报告。
- 随附 [L01 题包](docs/lessons/L01练习包.json) 与 [M01 题包](docs/lessons/M01练习包.json)，导入同机型课堂可生成独立副本。自动判分面向这两个标准课例的指定截面。考核隐藏提示和参考方案，不提供监考功能。
- 规则、测量和评分在本地完成。可选讲解接口默认关闭，当前未附带或连接 Qwen 模型。

## 构建与验证

开发环境使用 Windows 11 x64、PowerShell 7、Node.js 24、npm 11 和 Git。首次构建需要下载依赖。在仓库根目录运行以下脚本。

```powershell
pwsh -File .\build-win.ps1
```

脚本按锁文件安装依赖，执行类型检查、ESLint 和 Vitest，在 `dist` 生成 Windows 安装包。已有同名文件时请先归档。开发调试用 `npm run dev`，复核覆盖率用 `npm run test:coverage`。

P7 本地通过 1,009 项自动化测试，另以 42 个样件报告复核 229 个去料阶段。双面网格仅为离散仿真，不能据此判断实际装夹、结构强度或钻尖形状。独立断网且未安装 Node.js 的 Windows 11 净机测试和教师试课仍待完成。

[发布源码 ZIP](https://github.com/LoveGrapejelly147/NC-Studio/releases/download/v0.7.0-p7/NC-Studio-0.7.0-P7-source.zip) · [第三方许可](https://github.com/LoveGrapejelly147/NC-Studio/releases/download/v0.7.0-p7/THIRD-PARTY-NOTICES.txt) · [课堂算例](docs/lessons/results.csv)

## 来源与许可

本项目基于 Ismael Figueiredo 的 [CNC Simulator v0.23.0](https://github.com/ismael-figueiredo/cnc-simulator/tree/0c30eca35b4b492fc6e0a3ed63b16216d58d3fe0) 开发，沿用 [GNU GPL 第 3 版或以后版本](LICENSE)。原作版权 © 2026 Ismael Figueiredo。教学版增加中文本地化、实训机型、课堂评分、偏差追溯和 Windows 安装保护，独立维护版本与发布包。

[贡献指南](CONTRIBUTING.md) · [版本记录](CHANGELOG.md) · [上游英文说明](README.upstream.md) · [上游葡萄牙语说明](README.pt-BR.md)

NC Studio is an offline Simplified Chinese CNC training simulator for Windows 11 x64, derived from CNC Simulator. It includes turning and milling lessons, toolpath simulation, measurement, and reproducible grading.
