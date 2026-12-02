import { useStore } from '../editor/useStore';
import { Modal } from './Modal';

export function HelpDialog() {
  const store = useStore();
  return (
    <Modal title="使用说明与本题验证步骤" onClose={() => store.setModal(null)} wide>
      <div className="help">
        <h3>快速上手</h3>
        <ol>
          <li>顶栏选择工具：<code>V</code> 检查 / <code>B</code> 地形笔 / <code>R</code> 矩形填充 / <code>E</code> 擦除 / <code>I</code> 拾取 / <code>H</code> 平移。</li>
          <li>在左侧「地形与 16 项映射」选择地形；点击 16 个掩码槽之一，再点下方图集贴片即可修改该掩码对应的真实图集索引。</li>
          <li>左键在画布绘制；拖拽笔划整条合并为一次撤销（<code>Ctrl+Z</code>，重做 <code>Ctrl+Shift+Z</code>）。</li>
          <li>右键 / 中键 / 按住空格拖拽平移；滚轮以光标为锚缩放；「适应」按钮或 <code>F</code> 回到全图。</li>
          <li>右侧检查器点击任意格查看地形、邻接掩码位与真实图集索引；统计面板实时显示贴片绘制量、块重建与保留像素。</li>
          <li>「保存」写入 IndexedDB（图集随工程保存）；「导出JSON」得到可再导入的工程文件；「导出PNG」按指定格矩形导出并逐格核对。</li>
        </ol>

        <h3>动画贴片（本题新增）</h3>
        <p>
          基础地形映射的每一项都可扩展为**静态图或动画片段**：每段列出若干图集帧及各自的
          **正整数持续拍数**，每格还有**整数相位偏移 φ**。求帧严格按公式：
          <code> p = 非负余数(t + φ, 总时长)</code>，按左闭右开的累计区间
          <code> [0,b0)、[b0,b0+b1)…</code> 选帧。全局整数拍 <code>t</code> 只由时钟推进，
          <strong>暂停、拖跳、重开、进入视口都按同一公式求值，绝不按绘制次数推进</strong>。
        </p>
        <div className="verify-step">
          <strong>① 大片慢水 + 少量快火把：</strong>演示工程里河水塘每格 3 帧、每帧 4 拍（周期 12 拍，缓慢起伏），
          火把每帧 1 拍（周期 2 拍，快速闪动），两者共用同一个 <code>t</code>。左下 HUD 显示当前拍，
          点 <code>⏸/▶</code> 暂停/播放，<code>◀|</code>/<code>|▶</code> 单拍前后（或键盘 <code>P</code>/<code>,</code>/<code>.</code>）。
        </div>
        <div className="verify-step">
          <strong>② 镜头移走再回来：</strong>平移到别处再平移回来，水面不会从第一帧重来——
          它按当前 <code>t</code> 直接求值；长时间不变的位置不会产生逐帧扫描工作（搬出视口的块重新进入时才补扫描）。
        </div>
        <div className="verify-step">
          <strong>③ 检查器看区间解释：</strong>用「检查」点一个水格，右侧显示片段、相位 φ、
          各帧 <code>[start,end)</code> 累计区间，以及 <code>(t+φ) mod 周期</code> 落在哪一段 → 帧号 → 图集索引。
        </div>
        <div className="verify-step">
          <strong>④ 拖跳与远拍：</strong>在「动画」面板把「跳到拍」改成一个很大的整数（如 123456）点「拖跳到该拍」，
          水面/火把按公式一步求出该拍的帧，不补跑中间过期事件；再回到小拍数值正确。
        </div>
        <div className="verify-step">
          <strong>⑤ 邻接变化换片段：</strong>擦掉水塘边缘一格，旁边水格的掩码变化、可能换到另一个映射片段，
          但该格相位 φ 不变，按新片段周期重新求帧；连接关系（掩码）与动画互不影响。
        </div>
        <div className="verify-step">
          <strong>⑥ 有限区间录制：</strong>「动画」→「录制 PNG 序列」，填格矩形、倍率、起始拍、拍数，
          逐拍导出 PNG + 拍号清单 <code>manifest.json</code>；每帧会与「同拍预览」逐格像素哈希核对并报告通过数。
        </div>

        <h3>接头规则（题目硬性约定）</h3>
        <p>
          每个单元只保存<strong>地形身份</strong>。同一图层内，上方同类=1、右=2、下=4、左=8，
          求和得到 0..15 掩码，作为该地形完整 16 项映射的下标取贴片。空格或相邻为不同地形不连；
          另一图层的同类格<strong>不参与</strong>邻居计算。擦除一格后，其四邻掩码立即重算，
          相邻贴片会换成封头/拐角，不会保留指向空格的路口。
        </p>

        <h3>建议的手工验证路径（与内置自检/Node 测试一一对应）</h3>
        <div className="verify-step">
          <strong>① 负坐标：</strong>载入「跨块验证工程」，缩小后平移到左上角，草地基底延伸到
          <code> x=-48, y=-36</code>；在 <code>(-1,-1)</code> 附近用地形笔绘制，检查器显示坐标为负且掩码正确
          （逆变换用 <code>Math.floor</code>，不会把 -0.2 落到 0 格）。
        </div>
        <div className="verify-step">
          <strong>② 跨层同类不接：</strong>图层面板显示「跨层同类验证（默认隐藏）」层。
          该层在 <code>(16,0)/(17,0)/(16,-1)</code> 有三格泥路，与主干道同坐标重叠；
          用检查器分别查看两层同一格的掩码：道路层为十字/直连，验证层只在自身三格内求接头。
        </div>
        <div className="verify-step">
          <strong>③ 画完再换映射：</strong>选中「泥土路」，把掩码 <code>2</code>（仅右连）槽的映射改指向任意其他图集格
          （或点选图集里另一贴片）；所有对应贴片即时更换，格数据与撤销栈不变。可在统计中看到引用块重建数。
        </div>
        <div className="verify-step">
          <strong>④ 跨块拐弯与边界擦除：</strong>演示工程的 <code>(16,16)</code> 是跨块角点
          （自身块 <code>@1,1</code>，左邻在 <code>@0,1</code>，上邻在 <code>@1,0</code>）；
          边界格 <code>(0,16)</code> 原为水平直连（掩码 10）。用擦除工具点掉它，
          检查器看左邻 <code>(-1,16)</code> 掩码变为 8（只剩左）、右邻 <code>(1,16)</code> 变为 2（只剩右）；
          平移经过该区域，旧块不会盖回新接头（自检含像素级断言）。
        </div>
        <div className="verify-step">
          <strong>⑤ 撤销整条笔划：</strong>用地形笔拖一条穿过多个块的长线，一次 <code>Ctrl+Z</code> 全部恢复；
          撤销恢复的是地形身份，接头随之重算。
        </div>
        <div className="verify-step">
          <strong>⑥ 关闭后重开：</strong>点「保存」命名工程（或直接等待自动保存），刷新/关闭重开页面，
          应用自动恢复自动保存工程；也可在「工程」对话框打开命名记录或导入导出的 JSON。
        </div>
        <div className="verify-step">
          <strong>⑦ 性能对照：</strong>在大片已绘区域反复平移：分块模式下「累计贴片绘制」几乎不增长、
          「累计保留像素」持续增加；切到「逐格直绘」后每帧「本帧贴片绘制」等于可见格数。
          做一次跨块边缘编辑，观察「本帧块重建」只命中相关块（含邻块）。
        </div>

        <h3>自动化验证</h3>
        <p>
          工程内 <code>npm test</code> 使用 Node 22 + tsx 运行 17 组核心场景与附加断言
          （负坐标、位权掩码、异质/跨层不接、批量集合、整笔划撤销重做、跨块脏键、
          引用块失效、换映射派生、JSON 往返与非法文件拒绝、内存存储、演示工程边界擦除，
          以及动画求帧公式/分相位调度/换片段相位不变/片段往返）。
          应用内「自检」面板在此外再执行真实 Canvas 导出逐格核对、分块缓存像素级陈旧性检查、
          动画分块旧像素清除检查与 IndexedDB 往返。
          构建验证：<code>npm run build</code>（tsc 严格类型检查 + Vite 打包）。
        </p>
      </div>
    </Modal>
  );
}
