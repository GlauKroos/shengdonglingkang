import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Lock, ShieldCheck } from 'lucide-react';

const PIPELINE = [
  '4 段录音',
  '16 kHz 单声道',
  '2 秒窗 / 1 秒步长切片',
  'RMS ≥ 5e-3 去静音',
  'WavLM-large',
  '切片分数池化',
  'Platt 校准',
  '阈值分级',
];

const METRICS = [
  { k: '5 折交叉验证 AUC', v: '0.948 ± 0.023', d: '228 人（PD 113 / HC 115）受试者级分层；各折 0.981 / 0.970 / 0.921 / 0.929 / 0.941' },
  { k: '折外（OOF）AUC', v: '0.914', d: '228 人折外预测合并；灵敏度 82.3% / 特异度 89.6%（阈值取 OOF 的 Youden 指数）' },
  { k: '留出测试 AUC', v: '0.931', d: '81 位留出受试者：NeuroVoz 16 / IPVS 23 / MDVR-KCL 19 / PC-GITA 23' },
  { k: '留出测试灵敏度 / 特异度', v: '67.5% / 90.2%', d: '固定 OOF 阈值 p = 56.2%；跨语料 PC-GITA 子集灵敏度偏低（41.7%），IPVS 为 100% / 100%' },
  { k: '切片级 AUC（各折验证）', v: '0.79–0.82', d: '单个 2 秒切片判别力有限，按人池化后才达到受试者级 AUC' },
  { k: '概率校准', v: 'Brier 0.139 → 0.122', d: 'Platt 校准后折外概率的 Brier 分数下降约 12.6%' },
];

const FEATURES = [
  ['f0_mean', '音高（基频）', '自相关法逐帧估计，男女参考区间分开给'],
  ['f0_std', '音高稳定性', '基频标准差（半音），越大=调门忽高忽低'],
  ['jitter', '声带周期稳定性', '相邻声门周期相对扰动，%'],
  ['shimmer', '振幅稳定性', '相邻周期振幅相对扰动，%'],
  ['hnr', '嗓音清晰度', '谐噪比 dB，偏低=沙哑、气声多'],
  ['syl_rate', '语速', '能量包络起伏估算的音节率'],
  ['pause_mean', '平均停顿', '句中停顿平均时长'],
  ['voiced_ratio', '有效发声占比', '真正有声音的帧占比'],
  ['snr', '录音信噪比', '人声与底噪差距，衡量录音质量'],
  ['centroid', '音色亮度', '频谱质心 Hz，受设备影响，仅作参考'],
];

export default function About() {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-24 pt-10 sm:px-6">
      <Badge variant="outline" className="mb-3 border-primary/30 bg-primary/5 text-primary">方法说明</Badge>
      <h1 className="text-3xl font-semibold tracking-tight">模型、数据与边界</h1>
      <p className="mt-3 text-sm leading-6 text-muted-foreground">
        声动聆康是一个语音辅助筛查系统：受试者完成四段发声/朗读任务，系统用语音大模型分析帕金森病相关的言语改变，
        输出风险分级与可解释的声学特征。本页如实说明模型怎么训练、指标怎么来的、以及它不能做什么。
      </p>

      <Card className="mt-8">
        <CardHeader>
          <CardTitle className="text-base">推理流程</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap items-center gap-2">
            {PIPELINE.map((s, i) => (
              <span key={s} className="flex items-center gap-2">
                <span className={`rounded-full px-2.5 py-1 text-xs ${i === 0 || i === PIPELINE.length - 1 ? 'bg-primary text-primary-foreground' : 'bg-muted text-foreground'}`}>
                  {s}
                </span>
                {i < PIPELINE.length - 1 && <span className="text-xs text-muted-foreground">→</span>}
              </span>
            ))}
          </div>
          <div className="mt-5 space-y-2 text-sm leading-6 text-muted-foreground">
            <p>· 短句、词表、音节重复三段参与风险打分；持续元音（a—i）只用于声学特征。</p>
            <p>· 每段录音切成 2 秒窗口（步长 1 秒，末尾不足补齐），RMS 低于 5e-3 的静音切片剔除；若有效切片少于 3 段则不过滤并提示重录。</p>
            <p>· 每片独立过模型得到 logit，按切片数池化平均后经 Platt 校准 p = σ(2.1430·z + 0.6390)，判定阈值 p = 56.2%（对应 logit ≈ −0.182）。</p>
            <p>· 校准参数与阈值由 228 人（训练+验证）5 折交叉验证折外预测的 Youden 指数确定；上线模型在训练集 212 人上训练、验证集 16 人上选检查点，81 位留出受试者只用于最终评估。</p>
          </div>
        </CardContent>
      </Card>

      <Card className="mt-5">
        <CardHeader>
          <CardTitle className="text-base">模型结构</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm leading-6 text-muted-foreground">
          <p>· 骨干：WavLM-large（微软自监督语音大模型，24 层 Transformer，1024 维，约 3.17 亿参数，在 9.4 万小时语音上预训练），微调时解冻最后 4 层 Transformer。</p>
          <p>· 融合：取最后 4 层隐状态做均值融合（last4），在预训练各层上做消融后选型。</p>
          <p>· 分类头：两层 Conv1d(k=3) + LayerNorm + GELU + 残差，mean⊕std 池化 → Linear(2048→256) → GELU → Linear(256→1)。</p>
          <p>· 输入：16 kHz 单声道 2 秒切片（32000 采样点）；训练使用交叉熵 + 早停，部署使用验证集上选出的最优检查点（第 4 轮 EMA 权重）。</p>
          <p>· 浏览器端采用混合权重量化（合计约 179 MB，4 个分段文件串联推理）：Transformer 的注意力、前馈与输出投影线性层及分类头卷积为 4-bit 分块量化（MatMulNBits，block 128）；音频特征编码器的 7 层卷积与位置卷积为 8-bit 逐通道量化，以保留低层声学细节。与未量化（fp32）模型相比，输出 logit 的平均绝对偏差 0.0222、最大 0.1053、均值偏差 +0.0003；两段示例录音的端侧概率与未量化版本相差 0.4 / 0.0 个百分点，分级结论一致；单线程 WASM 推理约 0.54 秒/切片。</p>
        </CardContent>
      </Card>

      <Card className="mt-5">
        <CardHeader>
          <CardTitle className="text-base">数据与验证</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm leading-6 text-muted-foreground">
            数据来自 4 个公开语音语料：<strong className="text-foreground">NeuroVoz、PC-GITA</strong>（西班牙语）、
            <strong className="text-foreground">IPVS</strong>（意大利语）与 <strong className="text-foreground">MDVR-KCL</strong>（英语），
            共 309 位受试者（PD 153 / HC 156）、27,696 个 2 秒切片；按受试者隔离分为训练 212 / 验证 16 / 测试 81 人（按语料 × 标签分层）。
            5 折交叉验证在训练+验证共 228 人上进行：折外预测用于拟合 Platt 校准与 Youden 阈值，并报告其区分度；
            最终部署模型在训练集 212 人上训练（验证集 16 人用于选检查点），再对 81 位留出受试者做一次性评估。
          </p>
          <dl className="mt-4 divide-y">
            {METRICS.map((m) => (
              <div key={m.k} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2.5">
                <dt className="text-sm text-muted-foreground">{m.k}</dt>
                <dd className="num text-sm font-semibold">{m.v}</dd>
                <dd className="w-full text-xs text-muted-foreground sm:w-auto sm:text-right">{m.d}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 text-xs leading-5 text-muted-foreground">
            局限：每折验证约 45–46 人、留出测试 81 人，样本量仍小；5 折均值（0.948）、折外合并（0.914）与单次留出（0.931）之间存在明显波动；
            跨语料子集差异大（IPVS 留出 AUC 1.000，PC-GITA 留出 0.879、灵敏度 41.7%），且固定阈值下灵敏度低于特异度。
            同为单次留出评估，WavLM-Base+ 的 AUC（0.967）高于 WavLM-Large（0.931），WavLM-Large 以 5 折交叉验证作为主要选型证据。
            以上指标不能外推为临床性能。
          </p>
        </CardContent>
      </Card>

      <Card className="mt-5">
        <CardHeader>
          <CardTitle className="text-base">为什么是这 4 个任务</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm leading-6 text-muted-foreground">
          <p>· <strong className="text-foreground">词表（patata / perro / sombra）</strong>：覆盖重复爆破音、颤音与辅音连缀，对构音清晰度敏感。</p>
          <p>· <strong className="text-foreground">短句</strong>：数据集原句，长度与训练一致，采集韵律、语速与流畅度。</p>
          <p>· <strong className="text-foreground">音节重复（pa-ta-ka）</strong>：测构音灵活度，是帕金森语音中较敏感的任务。</p>
          <p>· <strong className="text-foreground">持续元音（a—i）</strong>：最干净的声学测量条件，用于音高、jitter、shimmer、谐噪比；不参与风险打分。</p>
        </CardContent>
      </Card>

      <Card className="mt-5">
        <CardHeader>
          <CardTitle className="text-base">声学特征的参考范围怎么定</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm leading-6 text-muted-foreground">
            参考区间来自本项目公开语料健康对照组的实测分布（p10~p90），而不是照抄文献值——文献值与这套手机录音 +
            压缩编码的提取流程对不上。区间只保留有意义的一侧（波动类指标越小越好，清晰度/语速越大越好），
            因此健康人不会因为「太稳」被标异常。这些指标只作客观描述，不参与风险判定。
          </p>
          <dl className="mt-4 grid gap-x-6 gap-y-2 sm:grid-cols-2">
            {FEATURES.map(([k, name, d]) => (
              <div key={k} className="text-xs leading-5">
                <dt className="font-medium text-foreground">{name} <span className="font-normal text-muted-foreground">({k})</span></dt>
                <dd className="text-muted-foreground">{d}</dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>

      <Card className="mt-5 border-primary/20 bg-primary/5">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Lock className="size-4 text-primary" /> 隐私与工程实现
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm leading-6 text-muted-foreground">
          <p>· 所有推理都在浏览器内完成（ONNX Runtime Web，WASM SIMD），录音不上传任何服务器；登录后仅把结构化结果（风险概率、各环节得分、特征数值）保存到个人档案，可随时删除。</p>
          <p>· 模型分 4 个分段文件、合计约 179 MB，首次使用下载后写入浏览器缓存，此后可离线筛查；模型文件本身不含任何用户数据。</p>
          <p>· 基本信息（性别/年龄）只用于选择参考区间和建议措辞；本机筛查记录存于 localStorage，可一键清除。</p>
          <p>· 不登录也能完整使用筛查，此时没有任何数据离开浏览器；登录是可选的云端档案功能（账号 + MySQL，口令加盐哈希存储）。</p>
        </CardContent>
      </Card>

      <Card className="mt-5">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <ShieldCheck className="size-4 text-primary" /> 边界与免责声明
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm leading-6 text-muted-foreground">
          <p>· 语音筛查只反映发声运动相关的部分特征。帕金森病诊断依靠病史、体格检查与影像学检查，本结果不能作为诊断依据。</p>
          <p>· 模型训练数据来自西班牙语（NeuroVoz、PC-GITA）、意大利语（IPVS）与英语（MDVR-KCL）公开语料；对其他语言或口音未做验证，带口音或非母语发音会使得分偏移。</p>
          <p>· 手机麦克风、环境噪声与压缩编码都会影响声学数值，录音质量差时请重录后再参考。</p>
          <p>· 如出现动作变慢、手抖、走路拖步、写字变小等症状，请直接就诊神经内科，不要等待筛查结果。</p>
        </CardContent>
      </Card>
    </div>
  );
}
