# 参与数控实训室

欢迎在 [本项目 Issues](https://github.com/LoveGrapejelly147/NC-Studio/issues) 提交可复现的问题、课程建议或改进计划。请勿公开企业加工程序、客户图纸、凭据或含个人信息的日志。

## 提交问题

写清版本、Windows 版本和缩放比例、机床与控制器、操作步骤、预期与实测。优先用随附 L01 或 M01 制作最小示例。涉及刀补时请区分直径、半径和工件零点，注明单位及正负方向。

## 代码改动

从 `main` 新建分支，按 [构建说明](README.md#从源码构建) 准备依赖。提交前运行 `npm run check` 和 `npm run test:coverage`。改变工艺、测量或评分逻辑时，请加入可独立复算的测试，避免把预期结果作为算法输入。界面改动请附不含个人信息的截图，并说明实际测试范围。

本项目采用 [GPL-3.0-or-later](LICENSE)。上游 CNC Simulator 的贡献说明保留在 [CONTRIBUTING.upstream.md](CONTRIBUTING.upstream.md)。
