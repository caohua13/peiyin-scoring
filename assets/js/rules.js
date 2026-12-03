/* ============================================================
   rules.js —— 评分规则与统分算法
   与《“声映红途，财启新程”红色与金融主题配音大赛 初赛评分表
   （分赛道 · 先定档后增减版）》逐条对应
   ============================================================ */

export const TIER_RATE = { 优秀: 0.9, 良好: 0.75, 合格: 0.55 };

/* ---------- 赛道与维度 ---------- */
const PRELIM_TRACKS = [
  {
    id: 'G',
    name: '革命主题赛道',
    short: '革命',
    color: '#c0392b',
    dims: [
      {
        key: 'k1', name: '主题契合与史实准确', max: 20,
        desc: '内容属近现代史革命建设主题；史实、人物、时间、称谓准确，无戏说歪曲',
        tiers: [{ name: '优秀', base: 18 }, { name: '良好', base: 15 }, { name: '合格', base: 11 }],
        refs: [
          { text: '史实细节考究，年代称谓、职务、番号完全准确', delta: 1 },
          { text: '选取冷门但真实的革命人物或事件', delta: 1 },
          { text: '关键史实、时间或人物称谓出错（未构成导向偏差）', delta: -2 },
          { text: '史实多处含混、张冠李戴，基本靠猜', delta: -1 }
        ]
      },
      {
        key: 'k2', name: '声音表现力与情感张力', max: 25,
        desc: '吐字清晰、气息稳、语调自然；情绪有层次，关键台词有感染力',
        tiers: [{ name: '优秀', base: 22 }, { name: '良好', base: 19 }, { name: '合格', base: 14 }],
        refs: [
          { text: '关键台词爆发力强，有明显记忆点', delta: 1 },
          { text: '吐字含糊，多处听不清', delta: -1 },
          { text: '全程一个调，无情绪起伏', delta: -2 },
          { text: '明显读稿感，像在念课文', delta: -1 }
        ]
      },
      {
        key: 'k3', name: '角色塑造与团队配合', max: 20,
        desc: '角色区分度明显，对手戏咬合紧密，多人衔接流畅无空白',
        tiers: [{ name: '优秀', base: 18 }, { name: '良好', base: 15 }, { name: '合格', base: 11 }],
        refs: [
          { text: '角色之间声音反差大，闭眼也能分清谁在说话', delta: 1 },
          { text: '团队 3—6 人全员有明确角色，无挂名队员', delta: 1 },
          { text: '多人配合生硬，抢话或出现长时间空白', delta: -1 },
          { text: '角色串音，同一人前后声音不统一', delta: -1 }
        ]
      },
      {
        key: 'k4', name: '思想内涵与精神传达', max: 15,
        desc: '能从具体人物事件透出信念力量，不靠口号堆砌',
        tiers: [{ name: '优秀', base: 14 }, { name: '良好', base: 11 }, { name: '合格', base: 8 }],
        refs: [
          { text: '能从具体人物的选择里透出信念，不喊口号也打动人', delta: 1 },
          { text: '全靠口号、标语堆砌，没有人物支撑', delta: -1 },
          { text: '主题理解偏浅，把革命叙事演成爽剧或段子', delta: -2 }
        ]
      },
      {
        key: 'k5', name: '原创性与脚本质量', max: 15,
        desc: '自主创作或对经典片段有实质重组；本子留有对话与情绪空间',
        tiers: [{ name: '优秀', base: 14 }, { name: '良好', base: 11 }, { name: '合格', base: 8 }],
        refs: [
          { text: '自主创作脚本，故事完整且有亮点', delta: 2 },
          { text: '片尾附史料出处或参考文献', delta: 1 },
          { text: '照搬原片台词与结构，无实质重组', delta: -1 },
          { text: '本子无对话空间，全程旁白念稿', delta: -1 }
        ]
      },
      {
        key: 'k6', name: '视频质量', max: 5,
        desc: '画面清晰稳定、音画同步、字幕准确',
        tiers: [{ name: '优秀', base: 4 }, { name: '合格', base: 2 }],
        refs: [
          { text: '画面稳定、音画同步、字幕无错字', delta: 1 },
          { text: '全部视频素材为团队原创拍摄或原创制作', delta: 2 },
          { text: '音画不同步', delta: -1 },
          { text: '字幕错字较多（尤其人名、地名、机构名）', delta: -1 },
          { text: '背景音乐盖过人声', delta: -1 },
          { text: '视频素材为搬运或 AI 生成（两项合并计扣，最多 −1）', delta: -1 }
        ]
      }
    ]
  },
  {
    id: 'X',
    name: '新时代主题赛道',
    short: '新时代',
    color: '#1677ff',
    dims: [
      {
        key: 'k1', name: '主题契合与时代内涵', max: 20,
        desc: '聚焦党的十八大以来发展成就与文明风貌，切口具体不空泛',
        tiers: [{ name: '优秀', base: 18 }, { name: '良好', base: 15 }, { name: '合格', base: 11 }],
        refs: [
          { text: '切口小而实，从一个具体变化折射大主题', delta: 1 },
          { text: '结合当下热点或身边真实案例，有现场感', delta: 1 },
          { text: '主题空泛，通篇宏大概念无落点', delta: -2 },
          { text: '内容与党的十八大以来这一时间范围不符', delta: -1 }
        ]
      },
      {
        key: 'k2', name: '声音表现力与情感传达', max: 25,
        desc: '吐字清晰、有讲述感而非播音腔；情绪随内容自然流动',
        tiers: [{ name: '优秀', base: 22 }, { name: '良好', base: 19 }, { name: '合格', base: 14 }],
        refs: [
          { text: '讲述感强，像在跟人说话而不是念稿', delta: 1 },
          { text: '情绪随内容自然流动，有起伏有停顿', delta: 1 },
          { text: '吐字含糊，多处听不清', delta: -1 },
          { text: '全程播音腔，端着说话不落地', delta: -1 },
          { text: '全程一个调，无情绪起伏', delta: -2 }
        ]
      },
      {
        key: 'k3', name: '角色塑造与团队配合', max: 20,
        desc: '人物立得住、可信；多人对话自然，衔接流畅',
        tiers: [{ name: '优秀', base: 18 }, { name: '良好', base: 15 }, { name: '合格', base: 11 }],
        refs: [
          { text: '角色之间声音反差大，区分度极高', delta: 1 },
          { text: '团队 3—6 人全员有明确角色，无挂名队员', delta: 1 },
          { text: '人物立不住，像在扮演概念而非具体的人', delta: -1 },
          { text: '多人配合生硬，抢话或出现长时间空白', delta: -1 }
        ]
      },
      {
        key: 'k4', name: '内容真实性与价值导向', max: 15,
        desc: '事例、数据、政策表述准确，导向积极不生硬',
        tiers: [{ name: '优秀', base: 14 }, { name: '良好', base: 11 }, { name: '合格', base: 8 }],
        refs: [
          { text: '数据、政策表述准确，片尾附来源', delta: 1 },
          { text: '导向积极但表达克制，不喊口号', delta: 1 },
          { text: '数据、政策表述有误（未构成导向偏差）', delta: -2 },
          { text: '事例编造或明显夸大，经不起核实', delta: -1 }
        ]
      },
      {
        key: 'k5', name: '创新表达与脚本质量', max: 15,
        desc: '形式有新意、语言贴近当代；本子留有对话与情绪空间',
        tiers: [{ name: '优秀', base: 14 }, { name: '良好', base: 11 }, { name: '合格', base: 8 }],
        refs: [
          { text: '自主创作脚本，形式有新意且故事完整', delta: 2 },
          { text: '语言贴近当代，有网感但不油滑', delta: 1 },
          { text: '套用现成宣传片结构，无个人表达', delta: -1 },
          { text: '本子无对话空间，全程旁白念稿', delta: -1 }
        ]
      },
      {
        key: 'k6', name: '视频质量', max: 5,
        desc: '画面清晰稳定、音画同步、字幕准确',
        tiers: [{ name: '优秀', base: 4 }, { name: '合格', base: 2 }],
        refs: [
          { text: '画面稳定、音画同步、字幕无错字', delta: 1 },
          { text: '全部视频素材为团队原创拍摄或原创制作', delta: 2 },
          { text: '视频素材为 AI 生成且片尾完整标注生成方式与工具', delta: 1 },
          { text: '音画不同步', delta: -1 },
          { text: '字幕错字较多（尤其政策术语、数据）', delta: -1 },
          { text: '背景音乐盖过人声', delta: -1 },
          { text: '视频素材为搬运或 AI 生成（两项合并计扣，最多 −1）', delta: -1 }
        ]
      }
    ]
  },
  {
    id: 'J',
    name: '金融主题赛道',
    short: '金融',
    color: '#f5a623',
    dims: [
      {
        key: 'k1', name: '金融史实与专业准确', max: 20,
        desc: '机构名、货币名、年份、人物职务、业务逻辑准确，术语规范',
        tiers: [{ name: '优秀', base: 18 }, { name: '良好', base: 15 }, { name: '合格', base: 11 }],
        refs: [
          { text: '机构名、货币名、年份、职务全部准确，可对着史料核查', delta: 1 },
          { text: '业务细节真实可信（如扁担银行的账目、银元之战的比价）', delta: 1 },
          { text: '机构名、货币名或年份出错', delta: -2 },
          { text: '业务逻辑有明显硬伤，内行一听即穿', delta: -1 }
        ]
      },
      {
        key: 'k2', name: '声音表现力与情感传达', max: 25,
        desc: '吐字清晰、专业内容讲得懂也讲得动人，术语处理自然',
        tiers: [{ name: '优秀', base: 22 }, { name: '良好', base: 19 }, { name: '合格', base: 14 }],
        refs: [
          { text: '专业术语发音准确，且自然融进剧情不打断', delta: 1 },
          { text: '专业内容讲得懂也讲得动人，外行能跟上', delta: 1 },
          { text: '吐字含糊，多处听不清', delta: -1 },
          { text: '术语念错或生硬照读，明显不理解含义', delta: -1 },
          { text: '全程一个调，无情绪起伏', delta: -2 }
        ]
      },
      {
        key: 'k3', name: '角色塑造与团队配合', max: 20,
        desc: '人物身份感强（行长、会计、商户等各有其声），专业对话可信',
        tiers: [{ name: '优秀', base: 18 }, { name: '良好', base: 15 }, { name: '合格', base: 11 }],
        refs: [
          { text: '人物身份感强，行长、会计、商户各有其声', delta: 1 },
          { text: '团队 3—6 人全员有明确角色，无挂名队员', delta: 1 },
          { text: '角色身份模糊，听不出职业与立场差别', delta: -1 },
          { text: '多人配合生硬，抢话或出现长时间空白', delta: -1 }
        ]
      },
      {
        key: 'k4', name: '主题契合与思想内涵', max: 15,
        desc: '能引出“金融为民”的初心，不停在知识介绍层面',
        tiers: [{ name: '优秀', base: 14 }, { name: '良好', base: 11 }, { name: '合格', base: 8 }],
        refs: [
          { text: '能从具体业务里透出“金融为民”的初心', delta: 1 },
          { text: '落到当下普惠金融、数字人民币等现实关照', delta: 1 },
          { text: '停在知识介绍层面，成了金融科普片', delta: -1 },
          { text: '主题理解偏，把金融史演成权谋或炫富叙事', delta: -2 }
        ]
      },
      {
        key: 'k5', name: '原创性与脚本质量', max: 15,
        desc: '自主创作或实质重组；本子留有对话与情绪空间',
        tiers: [{ name: '优秀', base: 14 }, { name: '良好', base: 11 }, { name: '合格', base: 8 }],
        refs: [
          { text: '自主创作脚本，金融逻辑清晰且有亮点', delta: 2 },
          { text: '片尾附史料出处或参考文献', delta: 1 },
          { text: '史料直接照搬，无情节设计与人物塑造', delta: -1 },
          { text: '本子无对话空间，全程旁白念稿', delta: -1 }
        ]
      },
      {
        key: 'k6', name: '视频质量', max: 5,
        desc: '画面清晰稳定、音画同步、专有名词字幕无误；AI 生成或搬运不影响本项得分',
        tiers: [{ name: '优秀', base: 4 }, { name: '合格', base: 2 }],
        refs: [
          { text: '画面稳定、音画同步、专有名词字幕无误', delta: 1 },
          { text: '全部视频素材为团队原创拍摄或原创制作', delta: 2 },
          { text: '音画不同步', delta: -1 },
          { text: '字幕错字较多（尤其机构名、货币名、年份）', delta: -1 },
          { text: '背景音乐盖过人声', delta: -1 },
          { text: '视频素材为搬运或 AI 生成（两项合并计扣，最多 −1）', delta: -1 }
        ]
      }
    ]
  }
];

const PRELIM_TRACK_MAP = Object.fromEntries(PRELIM_TRACKS.map(t => [t.id, t]));

/* ============================================================
   决赛：三大赛道统一评分标准
   ------------------------------------------------------------
   决赛三个赛道（革命 / 新时代 / 金融）使用完全相同的六个维度、
   完全相同的分值与加减分参考，保证跨赛道可比。
   初赛沿用原细则（PRELIM_TRACKS），已完成的初赛评分不受影响。
   ============================================================ */
const FINAL_UNIFIED_DIMS = [
  {
    key: 'k1', name: '主题契合与内容准确', max: 20,
    desc: '紧扣大赛主题、取材真实具体；史实、机构、年份、数据等细节准确，无戏说与硬伤',
    tiers: [{ name: '优秀', base: 18 }, { name: '良好', base: 15 }, { name: '合格', base: 11 }],
    refs: [
      { text: '找到具体而独特的人物或事件切口，不是泛泛抒情', delta: 1 },
      { text: '史实、机构名、年份、数据可追溯到公开材料', delta: 1 },
      { text: '关键事实、称谓或数据出错（未构成导向偏差）', delta: -2 },
      { text: '与主题仅靠贴标签关联，换个标题也成立', delta: -1 }
    ]
  },
  {
    key: 'k2', name: '语言基本功', max: 20,
    desc: '普通话标准，吐字清晰、气息稳定；年代用语与专业术语读得准、用得对',
    tiers: [{ name: '优秀', base: 18 }, { name: '良好', base: 15 }, { name: '合格', base: 11 }],
    refs: [
      { text: '全程无吞音吃字，字音饱满清晰', delta: 1 },
      { text: '专业术语与年代称谓发音准确、用法正确', delta: 1 },
      { text: '口音或含混影响听懂', delta: -1 },
      { text: '多处读错字、念错术语', delta: -1 },
      { text: '语速失控，抢拍或拖沓', delta: -1 }
    ]
  },
  {
    key: 'k3', name: '声音表现力与角色塑造', max: 25,
    desc: '情绪有层次、关键台词有感染力；角色区分度高，对手戏咬合紧密',
    tiers: [{ name: '优秀', base: 22 }, { name: '良好', base: 19 }, { name: '合格', base: 14 }],
    refs: [
      { text: '关键台词有记忆点，能带动观众情绪', delta: 2 },
      { text: '角色声音反差明显，闭眼也能分清谁在说话', delta: 1 },
      { text: '全程一个调，听不出情绪变化', delta: -2 },
      { text: '明显读稿感，像在念课文', delta: -1 },
      { text: '角色串音，同一人物前后声音不统一', delta: -1 }
    ]
  },
  {
    key: 'k4', name: '声画同步与节奏', max: 15,
    desc: '口型与配音对位准确；节奏张弛有度，多人衔接无空白、无抢话',
    tiers: [{ name: '优秀', base: 14 }, { name: '良好', base: 11 }, { name: '合格', base: 8 }],
    refs: [
      { text: '口型严丝合缝，重音与画面对齐', delta: 1 },
      { text: '多人转换自然，无明显空白段落', delta: 1 },
      { text: '音画不同步，明显错位', delta: -2 },
      { text: '多人衔接抢话或出现长时间空白', delta: -1 },
      { text: '剪辑跳切生硬，打断叙事', delta: -1 }
    ]
  },
  {
    key: 'k5', name: '思想内涵与价值导向', max: 10,
    desc: '从具体人物与事件中自然透出信念力量与专业精神，导向积极而不生硬',
    tiers: [{ name: '优秀', base: 9 }, { name: '良好', base: 7 }, { name: '合格', base: 5 }],
    refs: [
      { text: '立意自然，靠故事本身打动人，不喊口号', delta: 1 },
      { text: '结尾升华克制，留有余味', delta: 1 },
      { text: '内容空泛，只剩口号堆砌', delta: -1 },
      { text: '表达存在导向偏差（另按「额外扣分」处理）', delta: -2 }
    ]
  },
  {
    key: 'k6', name: '创意呈现与技术完成度', max: 10,
    desc: '形式有新意、脚本完整；画面清晰稳定、字幕准确、混音平衡',
    tiers: [{ name: '优秀', base: 9 }, { name: '良好', base: 7 }, { name: '合格', base: 5 }],
    refs: [
      { text: '自主创作脚本，形式有新意且故事完整', delta: 2 },
      { text: '画面稳定、构图用心，字幕零错字', delta: 1 },
      { text: '背景音乐盖过人声', delta: -1 },
      { text: '字幕错字较多，或与配音不一致', delta: -1 },
      { text: '画面模糊、抖动、严重偏色', delta: -1 },
      { text: '素材为搬运或 AI 生成，片尾未标注', delta: -1 }
    ]
  }
];

function cloneUnifiedDims() {
  return FINAL_UNIFIED_DIMS.map(d => ({
    ...d,
    tiers: d.tiers.map(t => ({ ...t })),
    refs: d.refs.map(r => ({ ...r }))
  }));
}

export const FINAL_TRACKS = [
  { id: 'G', name: '革命主题赛道', short: '革命', color: '#c0392b', dims: cloneUnifiedDims() },
  { id: 'X', name: '新时代主题赛道', short: '新时代', color: '#1677ff', dims: cloneUnifiedDims() },
  { id: 'J', name: '金融主题赛道', short: '金融', color: '#f5a623', dims: cloneUnifiedDims() }
];

export const FINAL_TRACK_MAP = Object.fromEntries(FINAL_TRACKS.map(t => [t.id, t]));

/* 当前生效的细则：
   初赛 → 原各赛道细则（已有初赛成绩依赖这套维度，不可更改）
   决赛 → 统一标准 */
export let TRACKS = PRELIM_TRACKS;
export let TRACK_MAP = PRELIM_TRACK_MAP;

export function useFinalRubric() {
  TRACKS = FINAL_TRACKS;
  TRACK_MAP = FINAL_TRACK_MAP;
}

/* ---------- 额外扣分 ---------- */
export const EXTRA_DEDUCTIONS = [
  { label: '时长不足 3 分钟或超过 8 分钟', value: -5 },
  { label: '画面或声音严重不达标，无法正常观看', value: -10 },
  { label: '内容存在明显史实错误或政治导向偏差', value: '-10～-20', range: [-10, -20] },
  { label: '脚本抄袭、搬运他人成品、AI 直接生成未经加工', dq: true },
  { label: '配音使用 AI 语音合成、变声软件或他人代配', dq: true }
];

/* ---------- 同分复核加分（仅用于同分排序，不计入总分） ---------- */
export const REVIEW_BONUSES = [
  { label: '全部视频素材为团队原创拍摄或原创制作', value: '+3' },
  { label: '恰当运用方言、口技、拟音等特色手段且不影响理解', value: '+1～+2' },
  { label: '作品为完全自主创作脚本且未使用任何现成影视画面', value: '+2' }
];

/* ---------- 统分口径说明 ---------- */
export const SCORING_NOTES = [
  '每位评委对每件作品按所属赛道的 6 个维度打分：先勾选档位（优秀 / 良好 / 合格，档位自带基础分），再在该维度内自主增减分数。',
  '每个维度最终得分 = 档位基础分 + 增减分，不得超出该项满分，不得低于 0 分；合计满分为 100 分。',
  '额外扣分计入总分；其中「时长异常」由系统自动判定并统一扣分，避免同一事实出现不同判断。',
  '符合「取消参赛资格」情形的，由评委标记为建议，最终由统分员裁定；裁定为取消资格的作品照常列出分数，但不参与排名。',
  '统分公式：最终得分 =（9 位评委总分 − 一个最高分 − 一个最低分）÷ 7，保留两位小数。',
  '回避规则：评委遇本人指导、带班或亲属所在队伍须主动回避，该作品按剩余评委去一高一低后计算；有效分不足 3 个时不去极值，直接取平均。',
  '同分排序：① 先比「极端分歧度」（去掉的最高分与最低分之差，越小说明评委越一致）；② 相同比去极值后的平均分（未四舍五入）；③ 仍相同则依次比较剩余有效分中的第二高分、第三高分……；④ 全部相同者由系统随机决定。'
];

/* ============================================================
   评分参考细则（摘自《初赛评分表（分赛道 · 先定档后增减版）》）
   ============================================================ */

/** 一、评审总则 */
export const RULE_GENERAL = [
  { title: '配音要求', text: '配音必须由参赛队员本人录制，严禁使用 AI 语音合成、变声软件或他人代配。违者取消参赛资格。' },
  { title: '视频要求', text: '视频素材可使用 AI 生成，也可使用已有影视片段或网络素材。视频素材为搬运或 AI 生成的，按所属赛道“视频质量”维度的对应条款计扣，两项合并计扣，最多 −1 分。' },
  { title: '评审方式', text: '三赛道分开评分、分开排名。9 位评委独立打分，去掉一个最高分与一个最低分，其余 7 个分数取算术平均，保留两位小数。' },
  { title: '评委纪律', text: '评审期间不与参赛队伍私下沟通评分事宜；每份评分表须填写加减分理由；原始评分表与统分记录留存备查。' }
];

/** 二、打分方式（三步法） */
export const RULE_METHOD = {
  steps: [
    { title: '第一步 · 先定档', text: '在每个维度后勾选一个档位（优秀 / 良好 / 合格），档位自带基础分。' },
    { title: '第二步 · 再增减', text: '本赛道下方的“分维度加减分参考”仅供评委把握尺度，评委可在该维度内自主决定增减分数，把增减结果填入该维度“增减分”栏。增减分不设上限，原则上最终分不偏于档位基础分过多。' },
    { title: '第三步 · 额外扣分', text: '符合“六、额外扣分项”所列情形的进行额外扣分，计入总分；符合取消资格情形的进行标注，统一处理，但仍进行正常评分给出一个成绩。' },
    { title: '复核分', text: '设置复核分栏，用于区分同分排名，不算入总分。' }
  ],
  tiers: [
    { name: '优秀', desc: '该项表现出色，无明显短板', rate: '该项满分 × 90%' },
    { name: '良好', desc: '基本到位，偶有不足但不影响整体', rate: '该项满分 × 75%' },
    { name: '合格', desc: '有明显欠缺，勉强过关', rate: '该项满分 × 55%' }
  ],
  example: '示例：革命赛道「声音表现力与情感张力」满分 25 分 —— 勾“优秀”得基础分 22；评委认为台词有爆发力、情绪层次清楚，自主加 1 分，该项最终 23 分；若认为全程一个调、缺乏起伏，自主减 2 分，该项最终 20 分。'
};

/** 八、统分汇总表口径 */
export const RULE_TALLY = {
  formula: '最终得分 =（9 位评委总分 − 一个最高分 − 一个最低分）÷ 7（保留两位小数）',
  reviewFormula: '已取消复核分：同分排序改按 ① 极端分歧度（去高去低之差，越小越优先）→ ② 去极值平均分（未四舍五入）→ ③ 剩余有效分逐位比较 → ④ 系统稳定随机。',
  columns: [
    ['队伍名称 / 作品名称', '来自报名登记表'],
    ['赛道作品编号', '如 Xx01、J13'],
    ['评1 ~ 评9', '各评委对该作品的合计总分（含额外扣分）'],
    ['去高 / 去低', '9 个分数中的最高分与最低分，不参与平均'],
    ['均分', '去极值后 7 个有效分的算术平均（未四舍五入）'],
    ['最终得分', '均分保留两位小数'],
    ['总排名 / 赛道排名', '全部赛道合并排名 + 所属赛道内排名；同分按 极端分歧度 → 去极值平均分 → 剩余有效分逐位比较 → 系统随机']
  ]
};

/** 七、同分排序与回避规则 */
export const RULE_TIEBREAK = [
  { title: '同分排序', text: '先比同分复核分；相同比去极值后的平均分；仍相同，依次比较剩余 7 个有效分中的第二高分、第三高分……全部比完仍相同者，由系统随机决定。' },
  { title: '评委回避', text: '评委遇本人指导、带班或亲属所在队伍，须主动回避，该作品不计其分，按剩余 8 位评委去一高一低后 ÷ 6 计算。' },
  { title: '有效分不足 3 个', text: '不去极值，直接取平均。' },
  { title: '加分项与扣分项', text: '在均分之后计算，不参与去极值运算。' }
];

/** 九（一）、金融赛道史实核查参考点（非评分项） */
export const RULE_FIN_FACTS = [
  '中华苏维埃共和国国家银行：1932 年于江西瑞金成立，首任行长毛泽民',
  '长征途中随军转移的“扁担银行”',
  '陕甘宁边区银行、北海银行、冀南银行等根据地银行及其发行的货币',
  '1948 年 12 月 1 日中国人民银行在石家庄成立，第一套人民币发行',
  '建国初期“银元之战”“米棉之战”稳定物价',
  '1990 年上海证券交易所、1991 年深圳证券交易所相继开业',
  '新时代：普惠金融、绿色金融、数字人民币'
];

/** 九（二）、视频素材三类口径一览 */
export const RULE_MEDIA_TYPES = [
  { type: '团队原创拍摄 / 原创制作', allowed: '允许', rule: '视频质量项正常评分' },
  { type: 'AI 生成（图生视频、文生视频等）', allowed: '允许', rule: '视频质量项正常评分；若同时属搬运或 AI 生成，按对应条款计扣（最多 −1 分）' },
  { type: '搬运影视片段或网络素材', allowed: '允许', rule: '视频质量项正常评分，按“搬运或 AI 生成”条款计扣（最多 −1 分）' },
  { type: '配音使用 AI 合成 / 变声 / 他人代配', allowed: '禁止', rule: '取消参赛资格' }
];

/* ---------- 默认账号（密码哈希在 config.js 中覆盖） ---------- */export const DEFAULT_ACCOUNTS = [
  { id: 'j1', name: '评委1', role: 'judge' },
  { id: 'j2', name: '评委2', role: 'judge' },
  { id: 'j3', name: '评委3', role: 'judge' },
  { id: 'j4', name: '评委4', role: 'judge' },
  { id: 'j5', name: '评委5', role: 'judge' },
  { id: 'j6', name: '评委6', role: 'judge' },
  { id: 'j7', name: '评委7', role: 'judge' },
  { id: 'j8', name: '评委8', role: 'judge' },
  { id: 'j9', name: '评委9', role: 'judge' },
  { id: 'scorer', name: '统分员', role: 'scorer' }
];

/* ---------------- 计算 ---------------- */

export function round2(n) { return Math.round((n + Number.EPSILON) * 100) / 100; }
export function clamp(n, min, max) { return Math.min(max, Math.max(min, n)); }

/** 单个维度得分 */
export function computeDim(track, dim, tierName, adjust) {
  const tier = dim.tiers.find(t => t.name === tierName);
  const base = tier ? tier.base : 0;
  const adj = Number(adjust) || 0;
  const final = tier ? clamp(base + adj, 0, dim.max) : 0;
  return { base, adjust: adj, final, max: dim.max, hasTier: !!tier };
}

/**
 * 计算某位评委对某件作品的分项
 * @param {object} item  scores 文件中的 item
 * @param {string} trackId
 */
export function computeItemScore(item, trackId) {
  const track = TRACK_MAP[trackId];
  if (!track) return null;
  const data = item || {};
  const tiers = data.tiers || {};
  const adjust = data.adjust || {};
  const free = data.free || {};
  const freeMode = !!data.freeMode;

  /* 直接打总分：不看维度，只用评委给的总分 */
  if (data.mode === 'total') {
    const hasTotal = data.total != null && data.total !== '' && isFinite(Number(data.total));
    const base = hasTotal ? clamp(Number(data.total), 0, 100) : 0;
    const extraDeduct0 = clamp(Number(data.extraDeduct) || 0, -100, 0);
    return {
      dims: track.dims.map(dim => ({
        key: dim.key, name: dim.name, max: dim.max,
        base: null, adjust: 0, final: null, hasTier: false, free: false
      })),
      subtotal: base,
      extraDeduct: extraDeduct0,
      total: clamp(base + extraDeduct0, 0, 100),
      mode: 'total',
      totalScore: hasTotal ? base : null,
      freeMode: false,
      dq: !!data.dq,
      abstain: !!data.abstain,
      review: clamp(Number(data.review) || 0, 0, 6),
      note: data.note || '',
      complete: hasTotal && !data.abstain,
      savedAt: data.savedAt || null
    };
  }

  let subtotal = 0, allTiered = true;
  const dims = track.dims.map(dim => {
    const tierName = tiers[dim.key] || null;
    // 自由评分模式：评委直接给分，覆盖定档+增减
    const rawFree = free[dim.key];
    const hasFree = freeMode && rawFree != null && isFinite(Number(rawFree));
    if (!hasFree && !tierName) allTiered = false;
    const r = hasFree
      ? { base: clamp(Number(rawFree), 0, dim.max), adjust: 0, final: clamp(Number(rawFree), 0, dim.max), max: dim.max, hasTier: true }
      : computeDim(track, dim, tierName, adjust[dim.key]);
    subtotal += r.final;
    return { key: dim.key, name: dim.name, max: dim.max, ...r, free: hasFree };
  });
  const extraDeduct = clamp(Number(data.extraDeduct) || 0, -100, 0);
  const total = clamp(subtotal + extraDeduct, 0, 100);
  return {
    dims, subtotal, extraDeduct, total,
    mode: 'standard',
    freeMode,
    dq: !!data.dq,
    abstain: !!data.abstain,
    review: clamp(Number(data.review) || 0, 0, 6),
    note: data.note || '',
    complete: allTiered && !data.abstain,
    savedAt: data.savedAt || null
  };
}

/** 算术平均（不取极值；用于复核分均分） */
export function plainAvg(values) {
  const arr = values.filter(v => typeof v === 'number' && isFinite(v));
  if (!arr.length) return null;
  return arr.reduce((s, v) => s + v, 0) / arr.length;
}

/** 去极值平均 */
export function trimmedAvg(values) {
  const arr = values.filter(v => typeof v === 'number' && isFinite(v)).slice().sort((a, b) => a - b);
  const n = arr.length;
  if (n === 0) return { avg: null, high: null, low: null, used: [], n: 0 };
  if (n < 3) {
    const avg = arr.reduce((s, v) => s + v, 0) / n;
    return { avg, high: null, low: null, used: arr, n };
  }
  const high = arr[n - 1], low = arr[0];
  const used = arr.slice(1, n - 1);
  const avg = used.reduce((s, v) => s + v, 0) / used.length;
  return { avg, high, low, used, n };
}

function sortDesc(a, b) { return b - a; }

/** 同分 deterministic 随机（保证每次刷新结果一致） */
function seededRandom(id) {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) { h ^= id.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0) / 4294967296;
}

/**
 * 统分
 * @param {Array} works          作品数组
 * @param {Object} scoresByJudge { judgeId: { items: {workId: item} } }
 * @param {Array} judges         [{id,name}]
 * @param {Object} opts          { mode: 'prelim' | 'final' }
 *   初赛：去极值平均（9 位评委，去掉最高最低）
 *   决赛：算术平均（3 位评委，不掐极值）；分歧度 = 最高 − 最低；>15 分标记复议
 */
export function computeResults(works, scoresByJudge, judges, opts = {}) {
  const isFinal = opts.mode === 'final';
  const DISPUTE_GAP = opts.disputeGap != null ? opts.disputeGap : 15;

  const rows = works.map(work => {
    const track = TRACK_MAP[work.track];
    const cells = judges.map(j => {
      const file = scoresByJudge[j.id];
      const item = file && file.items ? file.items[work.id] : null;
      if (!item) return { judgeId: j.id, judgeName: j.name, state: 'none' };
      const s = computeItemScore(item, work.track);
      return {
        judgeId: j.id, judgeName: j.name, state: s.abstain ? 'abstain' : (s.complete ? 'done' : 'partial'),
        total: s.complete ? s.total : null,
        review: (s.complete && !s.abstain) ? s.review : null,
        dq: s.dq, score: s
      };
    });

    const valid = cells.filter(c => c.state === 'done' && typeof c.total === 'number');
    const totals = valid.map(c => c.total);

    // 决赛：算术平均，不掐极值；初赛：去极值平均
    let trim;
    if (isFinal) {
      const avg = plainAvg(totals);
      const arr = totals.slice().sort((a, b) => a - b);
      trim = {
        avg,
        high: arr.length ? arr[arr.length - 1] : null,
        low: arr.length ? arr[0] : null,
        used: arr,
        n: arr.length
      };
    } else {
      trim = trimmedAvg(totals);
    }

    // 决赛分歧度：最高分 − 最低分（评委一致性；越小越一致）
    const spread = (trim.high != null && trim.low != null) ? round2(trim.high - trim.low) : null;
    const disputed = isFinal && spread != null && spread > DISPUTE_GAP;

    // 复核分均分：按评分说明「加分项与扣分项在均分之后计算，不参与去极值运算」
    const reviewRaw = plainAvg(cells.filter(c => c.state === 'done' && typeof c.review === 'number').map(c => c.review));

    // 系统自动扣分（客观项）
    const auto = computeAutoDeduct(work);
    const judgeDq = cells.some(c => c.dq);
    // 取消资格最终决定权在统分员：评委标记仅为「建议」，在统分员裁定前不影响排名
    const final_ = work.dqFinal || null;
    const dq = final_ ? !!final_.dq : false;
    const dqPending = !final_ && judgeDq;   // 有评委建议但尚未裁定
    const finalAdj = trim.avg == null ? null : clamp(trim.avg + auto.total, 0, 100);
    const final = finalAdj == null ? null : round2(finalAdj);
    const finalRaw = finalAdj;
    const reviewAvg = reviewRaw == null ? null : round2(reviewRaw);

    return {
      workId: work.id, code: work.code, track: work.track, trackName: track ? track.name : '',
      team: work.team, work: work.work, submitter: work.submitter,
      cells, scores: totals, effective: trim.used,
      high: trim.high, low: trim.low,
      spread,                  // 分歧度：最高 − 最低
      disputed,                // 超过阈值，需复议
      disputeGap: DISPUTE_GAP,
      count: totals.length,
      final, finalRaw: trim.avg,
      reviewAvg, reviewRaw,
      dq,
      dqPending,               // 评委建议取消资格，待统分员裁定
      judgeDq,                 // 评委建议取消资格
      dqDecided: !!final_,     // 统分员是否已作出裁定
      dqReason: final_ ? final_.reason : '',
      dqBy: final_ ? final_.by : '',
      dqAt: final_ ? final_.at : '',
      dqVoteCount: cells.filter(c => c.dq).length,
      autoDeduct: auto,
      missing: !!work.missing,
      completeAll: valid.length === judges.length,
      tieKey: [final || 0, reviewAvg || 0, reviewRaw || 0, finalRaw || 0, ...trim.used.slice().sort(sortDesc)],
      rnd: seededRandom(work.id)
    };
  });

  const rankable = rows.filter(r => !r.dq && r.final != null);
  rankable.sort(compareRows);
  rankable.forEach((r, i) => { r.rank = i + 1; });
  rows.filter(r => r.final == null).forEach(r => { r.rank = null; });
  rows.filter(r => r.dq).forEach(r => { r.rank = null; });

  const byTrack = {};
  TRACKS.forEach(t => {
    const list = rankable.filter(r => r.track === t.id);
    list.forEach((r, i) => { r.trackRank = i + 1; });
    byTrack[t.id] = list;
  });

  const overall = rankable;
  const dqList = rows.filter(r => r.dq);
  const pending = rows.filter(r => r.final == null && !r.dq);
  const disputedList = rows.filter(r => r.disputed && !r.dq && r.final != null);

  return { rows, overall, byTrack, dqList, pending, disputedList, judges, mode: isFinal ? 'final' : 'prelim' };
}


/* ---------- 系统自动扣分（客观可判定项）----------
   对应评分表「六、额外扣分项」中可客观判定的情形：
   · 时长不足 3 分钟或超过 8 分钟 → 系统统一扣 5 分（不依赖评委主观判断）
   其余情形（音画严重不达标、史实/导向偏差）仍需评委人工判断。
*/
export const AUTO_DEDUCT_RULES = [
  { key: 'duration', label: '时长不足 3 分钟或超过 8 分钟', value: -5, desc: '由系统自动判定，所有评委统一执行，避免同一事实出现不同判断' }
];

export function computeAutoDeduct(work) {
  const list = [];
  let total = 0;
  const dur = Number(work && work.durationSec) || 0;
  if (dur > 0 && (dur < 180 || dur > 480)) {
    list.push({
      key: 'duration',
      label: (dur < 180 ? '时长不足 3 分钟' : '时长超过 8 分钟') + '（' + Math.floor(dur / 60) + ':' + String(Math.round(dur % 60)).padStart(2, '0') + '）',
      value: -5
    });
    total += -5;
  }
  return { items: list, total };
}

export function compareRows(a, b) {
  // 1 最终得分（初赛=去极值平均；决赛=算术平均），保留两位小数
  if ((b.final || 0) !== (a.final || 0)) return (b.final || 0) - (a.final || 0);
  // 2 同分：先比「极端分歧度」（最高分与最低分之差，越小越好 = 评委越一致）
  const spreadA = a.spread != null ? a.spread : ((a.high != null && a.low != null) ? (a.high - a.low) : 0);
  const spreadB = b.spread != null ? b.spread : ((b.high != null && b.low != null) ? (b.high - b.low) : 0);
  if (spreadA !== spreadB) return spreadA - spreadB;
  // 3 相同比去极值后的平均分（未四舍五入）
  if ((b.finalRaw || 0) !== (a.finalRaw || 0)) return (b.finalRaw || 0) - (a.finalRaw || 0);
  // 4 仍相同：依次比较剩余有效分中的第二高分、第三高分……（去极值后的有效分从高到低逐位比较）
  const aa = a.tieKey.slice(4), bb = b.tieKey.slice(4);
  const len = Math.max(aa.length, bb.length);
  for (let i = 0; i < len; i++) {
    const x = aa[i] == null ? -1 : aa[i];
    const y = bb[i] == null ? -1 : bb[i];
    if (x !== y) return y - x;
  }
  // 5 系统随机（固定 seed，保证稳定）
  return a.rnd - b.rnd;
}

/** 评委进度 */
export function judgeProgress(works, scoresByJudge, judges) {
  return judges.map(j => {
    const file = scoresByJudge[j.id];
    const items = file && file.items ? file.items : {};
    let done = 0, partial = 0;
    works.forEach(w => {
      const it = items[w.id];
      if (!it) return;
      const s = computeItemScore(it, w.track);
      if (s.abstain) done++;
      else if (s.complete) done++;
      else partial++;
    });
    return {
      id: j.id, name: j.name, done, partial,
      total: works.length,
      updatedAt: file ? file.updatedAt : null,
      percent: works.length ? Math.round((done / works.length) * 100) : 0
    };
  });
}

export function trackById(id) { return TRACK_MAP[id]; }

/* ============================================================
   决赛：作品整体质量等级认定
   —— 依据可核验的客观数据（初赛得分与位次、时长、画面分辨率、
      播放码率）给出 S/A/B/C/D 五档认定、建议分数区间与依据说明。
   结果仅作评委参考，采纳与否由评委决定，不影响评分上限。
   ============================================================ */
export const QUALITY_TIERS = [
  { key: 'S', label: 'S 级', title: '顶尖水准', desc: '可作为本届范本，语言功底与情感表达俱佳', min: 88, band: [88, 96], color: '#b3261e' },
  { key: 'A', label: 'A 级', title: '优秀', desc: '完成度高，个别细节仍有打磨空间', min: 85, band: [85, 93], color: '#c2410c' },
  { key: 'B', label: 'B 级', title: '良好', desc: '整体扎实，表达或技术层面存在明显提升点', min: 82, band: [82, 90], color: '#a16207' },
  { key: 'C', label: 'C 级', title: '合格', desc: '基本功尚可，感染力与完成度一般', min: 78, band: [78, 86], color: '#4d7c0f' },
  { key: 'D', label: 'D 级', title: '待提升', desc: '短板明显，需在语言、情感或技术层面重点改进', min: 0, band: [72, 82], color: '#475569' }
];

/**
 * @param {Object} work 决赛作品（需含 prelimScore；可选 durationSec / videoBuild）
 * @param {Object} ctx  { rankInFinal: 初赛在决赛队中的位次, total: 决赛队总数 }
 */
export function assessQuality(work, ctx = {}) {
  const basis = [];
  const score = typeof work.prelimScore === 'number' ? work.prelimScore : null;
  let tier = QUALITY_TIERS[QUALITY_TIERS.length - 1];

  if (score != null) {
    tier = QUALITY_TIERS.find(t => score >= t.min) || QUALITY_TIERS[QUALITY_TIERS.length - 1];
    basis.push({
      key: '初赛得分',
      value: score.toFixed(2) + ' 分',
      note: ctx.rankInFinal ? `在 20 支决赛队中位列第 ${ctx.rankInFinal}` : ''
    });
  } else {
    basis.push({ key: '初赛得分', value: '暂无', note: '缺少初赛成绩，等级按最低档给出' });
  }

  // 时长
  const dur = typeof work.durationSec === 'number' ? work.durationSec : null;
  if (dur != null) {
    const m = Math.floor(dur / 60), s = Math.round(dur % 60);
    const inRange = dur >= 180 && dur <= 480;
    basis.push({
      key: '作品时长',
      value: `${m} 分 ${String(s).padStart(2, '0')} 秒`,
      note: inRange ? '在 3–8 分钟规定区间内' : '超出 3–8 分钟区间，将触发系统扣分'
    });
  } else {
    basis.push({ key: '作品时长', value: '待检测', note: '视频转码完成后自动补全' });
  }

  // 画面与码率
  const vb = work.videoBuild || null;
  if (vb && vb.width && vb.height) {
    const px = vb.width * vb.height;
    const level = px >= 1920 * 1080 ? '1080P 及以上' : px >= 1280 * 720 ? '720P' : '低于 720P';
    basis.push({
      key: '画面规格',
      value: `${vb.width}×${vb.height}（${level}）`,
      note: px >= 1280 * 720 ? '清晰度满足放映要求' : '清晰度偏低，可能影响观感'
    });
    if (vb.playbackMB) {
      basis.push({ key: '转码体积', value: vb.playbackMB + ' MB', note: '已压缩为统一播放规格' });
    }
  } else {
    basis.push({ key: '画面规格', value: '待检测', note: '视频转码完成后自动补全' });
  }

  // 素材声明（来自决赛提交页；字段沿用提交页的取值）
  const ms = work.mediaStatement;
  if (ms) {
    const VIDEO_SRC = {
      original: { label: '团队原创拍摄/制作', clean: true },
      ai: { label: 'AI 生成画面', clean: true, note: '允许，按「搬运或 AI 生成」条款最多扣 1 分' },
      film: { label: '搬运影视片段', clean: true, note: '允许，按「搬运或 AI 生成」条款最多扣 1 分' },
      network: { label: '网络素材', clean: true, note: '允许，按「搬运或 AI 生成」条款最多扣 1 分' },
      mix: { label: '多种来源混合', clean: true, note: '允许，按实际使用条款计扣' }
    };
    const vs = VIDEO_SRC[ms.videoSource] || { label: '未声明', clean: true };
    basis.push({
      key: '画面素材',
      value: vs.label,
      note: vs.note || '无扣分项'
    });

    const audioClean = ms.audioRecording === 'self';
    basis.push({
      key: '人声录制',
      value: audioClean ? '全部本人录制' : (ms.audioRecording === 'partial' ? '部分非本人录制' : '未声明'),
      note: audioClean
        ? '符合「人声须由本队成员本人录制」要求'
        : '与「严禁 AI 配音 / 他人代配」条款存在冲突风险，建议评审核对音频'
    });

    if (!audioClean) {
      // 人声录制存疑时，等级上限压到 B
      const idx = QUALITY_TIERS.findIndex(t => t.key === tier.key);
      const floorIdx = QUALITY_TIERS.findIndex(t => t.key === 'B');
      if (idx < floorIdx) tier = QUALITY_TIERS[floorIdx];
    }
  } else {
    basis.push({ key: '素材合规', value: '待提交', note: '作品提交后自动补全声明信息' });
  }

  // 建议区间：以初赛得分为中心，随等级带宽浮动
  const mid = score != null ? score : (tier.band[0] + tier.band[1]) / 2;
  const half = 3.5;
  const lo = Math.max(0, Math.min(tier.band[0], mid - half));
  const hi = Math.min(100, Math.max(tier.band[1], mid + half));

  return {
    tier: tier.key,
    label: tier.label,
    title: tier.title,
    desc: tier.desc,
    color: tier.color,
    suggested: [round2(lo), round2(hi)],
    basis,
    confidence: score != null && vb ? '较高' : '一般',
    note: '依据初赛成绩与作品客观指标推导，仅作参考；最终得分以评委打分为准'
  };
}
