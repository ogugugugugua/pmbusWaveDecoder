# PMBus 波形分析仪 0.3 验证记录

## 0.3 波形参考增量验证

运行 `python -X utf8 tests/guide.py`，七个页签在交换通道前后共 14 次颜色检查通过，关闭弹窗后缩放、字段和采样统计保持一致。0.3 复跑合成图与协议测试通过。以下公开图统计来自 0.2 的解码回归，0.3 新增独立参考窗口。

这套测试用于回答两个不同的问题。第一，截图里能否找到正确的时钟、数据和起止条件。第二，已知位序后，软件能否正确解释 PMBus 事务。当前还没有目标控制器的内部截图、接收端逻辑门限和同步逻辑分析仪记录。公开图用于开发和回归，其中大多为 I²C、SMBus，少数为 PMBus。以下数字不能外推为目标控制器的整帧准确率。

## 公开截图和照片

从 Electrical Engineering Stack Exchange 的 107 个讨论中收集了 218 张图，以 SHA-256 去重。包含明暗背景、游标、菜单、信号重叠、多通道、密集显示、压缩、手机拍照、单路可见以及应答异常。全自动路径统一处理原始像素，没有向该路径传入样本对应的颜色、时基、框选、预期字节或修正项。

| 检查 | 结果 | 判断范围 |
|---|---|---|
| 全部公开输入 | 218 张均运行结束 | 213 张输出采样点，182 张有起止候选。仅为输出计数 |
| 有指定字节和应答的公开图 | 19 / 23 自动匹配 | 按时间拼接检测到 START 后的原始字节和应答，核对指定前缀。276 还要求保留冲突 |
| 上述图中完整可见序列复核 | 4 / 4 | 010、264、550、551 的全部可见时钟数、字节、ACK/NACK 及起止次序。四张经人工选取，不重复计入总数 |
| 自动未匹配的实拍图经校准 | 3 / 3 | 026、351、593 校准后匹配地址与应答，未填入任何预期位值 |
| 另两张应答特写 | 2 / 2 | 000、001 使用人工锚点复现作者箭头处的 ACK 或 NACK 中心电平 |
| 其余无可靠标注的公开图 | 193 张 | 只验证程序能否运行，没有给出正确率 |

字节对照来源包括屏上解码标签、原帖说明和人工逐拍判读。诊断结果与图像算法反复比对过，属于开发回归。无法可靠推断所有设备地址、命令、PEC 与故障根因。样本包内 212 张保留原图及作者署名，另 6 张仅提供来源。见[完整来源和判读依据](public-samples.md)及 tests/sources.json、reference.json、public-results.json。

### 可直接复查的例子

| 编号 | 现象及限制 |
|---|---|
| [275 / 276](https://electronics.stackexchange.com/questions/697133) | 同一 Mean Well PMBus 设备的两种写地址过程。275 为 0x47 W、ACK。276 在第九拍高电平中途出现 SDA 上升，保留 ACK? 与 STOP 冲突，不能确认普通 NACK |
| [000 / 001](https://electronics.stackexchange.com/questions/668675) | PMBus 电源应答不稳定。反光、同电平重叠和短截图，按作者标记校准颜色、窗口、电平和周期。001 手工忽略了一个与应答冲突的 STOP 候选，只核对应答中心 |
| [010](https://electronics.stackexchange.com/questions/744427) / [027](https://electronics.stackexchange.com/questions/445930) | 同为 0x0B W，前者 NACK，后者 ACK 低电平有抬升 |
| 026 / 351 / 593 | 前两张仅作四角校正，得到 0x0B W NACK 与 0x1A W NACK。593 使用颜色、范围、固定周期、电平和忽略两处干扰边沿，得到 0x19 W ACK。未验证其余边沿或完整帧 |
| 116 | PicoScope 上的 0x62 W 与应答匹配。截图中只提取 17 拍，随后读为 0x36、应答未知，仪器解码栏为 0x9B、ACK。此图只计首字节，禁止据此得出完整帧通过 |
| [151 / 152](https://electronics.stackexchange.com/questions/593348) | 密集 RIGOL 图的六字节前缀均与示波器标注相符。第一个 STOP 与第二个 START 的分隔仍需核对，末端有不完整字节 |
| 309 | 重叠图可见八拍，读为原始 0xAE，缺第九拍，保留 ACK? |
| 610 | 原始地址字节 0x40 一致。初次人工判为 ACK，程序输出 ACK?。第九拍有中间台阶，缺少实际门限，保留为未匹配 |

## 合成图的独立真值

Python 先生成事务的每一位、应答、时钟中心和 START / Sr / STOP 位置，再栅格化为示波器图像。边沿和位值保存在 tests/fixtures/truth.json。图像解码时没有传入颜色、周期、位值或边界。构造 PEC 使用多项式长除，解析器使用逐字节移位，均校验标准串 123456789 的 CRC-8 为 F4。

53 / 53 张的 2,446 个可见采样点和 121 个起止事件均匹配。要求位值、事件类别、数量和顺序一致，每个位置误差小于 0.34 个周期。协议检查使用预期的帧型和 PEC 开关，对完整帧核对所有原始字节、各次 ACK/NACK 和指定诊断。局部帧检查九种对齐、锚点和反向匹配。测试涵盖 4 px/周期、JPEG、浅色、四路、全高重叠、缩放、低时钟延展、连续多帧、截断、读结束异常、多个位置的 NACK、错误长度、缺 PEC 与错误 PEC。未豁免任何失败用例。详见 tests/synthetic-results.json。

## 协议和交互测试

- 通过 3,072 组有效构造。包含 8 种帧型、3 种 PEC 策略和 128 种地址位模式。保留地址仅用于位模式测试，不表示器件可占用。Block 交替覆盖 1 和 32 字节。
- 另检查 Block 计数 0、33、255、数据不足和多余、地址不一致、方向错误、无返回、无命令、PEC 被 NACK、组合读、所有裁剪点及未知位、九种偏移与字段锚点。运行 1,000 组固定随机种子的异常或截断输入，检查结构一致性与意外异常。
- 对 PAGE、PHASE、VOUT_MODE 的地址隔离、错误帧、未知位和截断进行状态回归。覆盖有符号 Linear11、Linear16、Direct、VID、状态位、时间估计、参考帧差异、无信号图、非法四角与错误命令表。
- Linux Chromium 离线载入完整页面。检查 10 个内置示例、定位、标尺、裁剪、交换通道、改位、撤销、保存和重开工程、四角校正与恢复、命令表、时序、参考帧、空白图、坏工程、不同窗口尺寸。另回放五个校准工程和九张公开原图，核对界面文字。未观察到页面发起 HTTP 或 HTTPS 请求。此项不涉及系统、扩展或浏览器自身的网络行为。

## Windows 发布验证

跨编译生成 Windows x64 PE32+ GUI 可执行文件。检查内嵌资源与离线 HTML 字节一致。当前环境为 Linux，无 Windows 桌面。浏览器策略限制直接打开本地文件，测试使用 Playwright 的 set_content 载入原样 HTML。Windows 上双击启动、公司 Edge 和杀毒策略、实际下载路径及签名放行仍待现场验证。压缩包内有等效的单文件 HTML。

## 开发复现

构建环境为 Python 3.12、Pillow 13、Node.js 24、Playwright、Chromium 和 ziglang 0.13.0。运行工具无需安装这些依赖。测试图已包含在源码包内，重新生成时需要 DejaVu Sans Mono Bold。建议在源码根目录以 UTF-8 模式运行。

```sh
python -X utf8 tests/generate.py
python -X utf8 tests/run.py
node tests/boundary.js
python -X utf8 build.py --win
python -X utf8 tests/ui.py
python -X utf8 tests/public_ui.py /path/to/PMBus-public-cases.zip
python -X utf8 tests/corpus.py /path/to/unpacked/images
```

首行用于重画合成图，可省略。构建时省去 --win 则只生成离线 HTML。界面测试默认使用 /usr/bin/chromium，可通过 CHROME 环境变量指定浏览器路径。最后一条在本地核对哈希，用临时目录展开 RGBA 后重写 tests/public-results.json。公开样本包可复测 212 张。
