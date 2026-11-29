// 急诊沟通卡 · 字段分级表（唯一事实源）
//
// 为什么单列这个文件：schema、完整性引擎、AI 问询脚本（DEPLOY.md）、卡片渲染
// 五处都要知道「哪些字段属于哪一档、怎么问、为什么问」。写五遍必然漂移，
// 而漂移的后果是「文档说 8 个字段，代码按 12 个算分」——分数骗人。
// 这里写一遍，其余全部从这里派生（DEPLOY.md 由 scripts/build-deploy.mjs 生成）。
//
// 分级依据：急诊病史采集的 AMPLE 骨架
//   A 过敏 · M 用药 · P 既往史 · L 这次事件 · E 环境/联系人
// 分层依据：T0 只保留「不问就会影响当下处置」的项；能靠家属现场补充的一律推到 T1/T2。

export const TIERS = ['T0', 'T1', 'T2'];

export const TIER_META = {
  T0: { label: '一分钟卡', acronym: 'T0', minutes: '≤3 分钟', fields: 8, blurb: '急诊走廊里能立刻出的那一张' },
  T1: { label: '标准卡', acronym: 'T1', minutes: '8–10 分钟', fields: 12, blurb: '住院 / 转院交接用' },
  T2: { label: '完整卡', acronym: 'T2', minutes: '20 分钟+', fields: 20, blurb: '慢病家庭长期维护' },
};

/**
 * 字段表。顺序即问询顺序，也是卡片上的呈现顺序（同源）。
 *
 * key       profile.json 中的取值路径（'a.b' 形式）
 * label     卡片上的显示名
 * tier      从哪一档开始必录（T0 字段在 T1/T2 中同样必录）
 * section   卡片分区 id
 * ask       问患者的一句话（直接抄用，不要改写）
 * guide     具体化引导：回答模糊时怎么追问
 * why       为什么急诊必须知道（写给自己看，防未来加字段时拍脑袋）
 */
export const FIELDS = [
  // ── T0：不问就会影响当下处置 ──────────────────────────────
  {
    key: 'identity.name',
    label: '患者姓名',
    tier: 'T0',
    section: 'identity',
    ask: '今天要看的是哪位患者？您是他的什么人（本人 / 子女 / 配偶 / 其他）？',
    guide: '先问姓名，再问关系。**如果本地已有档案，必须先读出来逐字核对**：「本地存的是「XXX」的档案，是同一个人吗？」不是就新建，绝不混用。',
    why: '身份闸。多患者家庭里把别人的病史挂错人，是本项目最大的事故来源。',
  },
  {
    key: 'identity.age',
    label: '年龄',
    tier: 'T0',
    section: 'identity',
    ask: '患者多大年纪？',
    guide: '记不清就说个大概（「七十多」），按数字记；实在不知道就记「不知道」，不要估一个精确值。',
    why: '年龄直接决定用药剂量、鉴别诊断顺序与卒中/心梗的风险先验。',
  },
  {
    key: 'identity.sex',
    label: '性别',
    tier: 'T0',
    section: 'identity',
    ask: '性别是？',
    guide: '「男 / 女」即可。',
    why: '影响鉴别（如育龄期腹痛）与部分检验参考区间。',
  },
  {
    key: 'chief_complaint.symptom',
    label: '这次哪里不舒服',
    tier: 'T0',
    section: 'complaint',
    ask: '这次主要是哪里不舒服？用您自己的话说就行。',
    guide: '**不要问「严重吗」**，要问具体：「是疼、是闷、是喘不上气、还是没劲？」「有没有吐、吐了几次、什么颜色？」把家属的原话记下来，不要改写成医学名词。',
    why: '主诉是急诊分诊的第一句话。原话比"翻译"更可靠。',
  },
  {
    key: 'chief_complaint.onset',
    label: '什么时候开始的',
    tier: 'T0',
    section: 'complaint',
    ask: '大概什么时候开始的？现在比刚开始是轻了还是重了？',
    guide: '引导到时间点：「几点钟发现的」「昨天晚饭前还是后」。记不清就说「记不清，大概昨天晚上」。',
    why: '起病时间是溶栓、抗凝逆转、感染窗口等处置的时间前提。',
  },
  {
    key: 'medications.anticoagulant',
    label: '抗凝 / 抗血小板药',
    tier: 'T0',
    section: 'meds',
    ask: '有没有在吃「防血栓」的药？比如华法林、利伐沙班、阿哌沙班、达比加群、阿司匹林、氯吡格雷、替格瑞洛。最后一次是什么时候吃的？',
    guide: '**这是急诊第一个要问的药**。家属常只说「在吃心脏药」，要念药名帮他想。停过的也要说：哪天停的、为什么停。实在记不清就拍药盒照片。明确没在吃也要记下来——「没吃」同样是有用的信息。',
    why: '决定出血风险、手术/穿刺能否立刻做、是否需要逆转剂。这是全表最高优先级的一项。',
  },
  {
    key: 'allergy',
    label: '药物过敏史',
    tier: 'T0',
    section: 'allergy',
    ask: '对什么药或东西过敏吗？过敏的时候是什么反应（起疹子 / 喘不上气 / 肿）？',
    guide: '**三态必居其一**：有（记药名+反应）、明确没有（「家里从来没听说过」）、不知道（「不清楚」）。不要用「应该没有吧」直接记成「没有」。',
    why: '过敏史是给药前的最后一道闸。记「未确认」比记错一个「无」安全得多。',
  },
  {
    key: 'history.conditions',
    label: '基础病',
    tier: 'T0',
    section: 'history',
    ask: '平时有哪些老毛病？高血压、糖尿病、心脏病、脑梗/脑出血、肾病、肝病、肿瘤、血液病、癫痫——有哪几个？',
    guide: '念清单让他勾。家属常漏掉「血压高但没吃药」这种，要追问「量过没有、高到多少」。',
    why: '基础病决定急诊的鉴别方向与用药禁忌（如肾功能差则造影剂、某些抗生素受限）。',
  },

  // ── T1：交接与留观时要补齐 ────────────────────────────────
  {
    key: 'identity.reporter',
    label: '信息提供者',
    tier: 'T1',
    section: 'identity',
    ask: '这些情况是您亲眼看到的，还是听别人说的？',
    guide: '本人 / 家属（写清关系）/ 护工 / 听说的。代述要在卡上标出来——医生会据此判断信息可靠度。',
    why: '代述信息与本人陈述的可靠度不同，医生需要知道区别。',
  },
  {
    key: 'medications.regular',
    label: '其他长期用药',
    tier: 'T1',
    section: 'meds',
    ask: '除了刚才那些，还在吃什么药？降压、降糖、护心、利尿、安眠的，名字或者药盒都行。',
    guide: '说「药名 + 一天几次 + 一次几片」。记不全就拍照药盒。**不要替患者合并同类药**。',
    why: '药物相互作用与肝肾负担评估的基础。',
  },
  {
    key: 'vitals',
    label: '最近一次生命体征',
    tier: 'T1',
    section: 'vitals',
    ask: '最近一次量的血压、心率、体温、血氧是多少？有血糖仪的话血糖也报一下。几点量的？',
    guide: '有设备就现测最好。「记不清数字就说大概高还是低」——但**不要编数字**，没测就记「未测」。',
    why: '生命体征是分诊分级与"要不要立刻处理"的直接依据。',
  },
  {
    key: 'redlines.personal',
    label: '医生叮嘱 / 家庭红线',
    tier: 'T1',
    section: 'redlines',
    ask: '医生有没有特别交代过「这个药不能停」「这个东西不能吃」这类话？',
    guide: '出院小结「注意事项」那一栏通常就是。照念即可，不要自己总结成医学建议。',
    why: '这些是既往医生已经做过的判断，比家属的推测可靠。',
  },

  // ── T2：长期维护 ─────────────────────────────────────────
  {
    key: 'chief_complaint.course',
    label: '发病经过',
    tier: 'T2',
    section: 'complaint',
    ask: '从最开始到现在，中间是怎么变化的？用过什么药、做过什么处理？',
    guide: '按时间顺序：「几点 → 什么表现 → 做了什么」。家属说过「吃了XX药没用」也要记。',
    why: '病程演变往往比单点症状更能说明问题（如"先吐后痛"与"先痛后吐"方向不同）。',
  },
  {
    key: 'history.surgeries',
    label: '手术 / 重大治疗史',
    tier: 'T2',
    section: 'history',
    ask: '做过大手术吗？比如开颅、心脏支架、搭桥、切除、透析、化疗、放疗？大概哪一年？',
    guide: '「支架不算大手术也要说」——它和抗血小板药直接相关。',
    why: '既往手术影响解剖结构、用药与本次处置选择（如支架术后停药风险）。',
  },
  {
    key: 'medications.insulin',
    label: '胰岛素',
    tier: 'T2',
    section: 'meds',
    ask: '打胰岛素吗？什么型号、打多少单位、饭前还是睡前？今天打过了吗？',
    guide: '胰岛素笔上有名字（诺和锐、德谷、甘精等）。「今天打没打、几点打的」很关键。',
    why: '低血糖与酮症风险，且是急诊最常见的可逆昏迷原因之一。',
  },
  {
    key: 'medications.recent_changes',
    label: '近 4 周用药变动',
    tier: 'T2',
    section: 'meds',
    ask: '最近一个月有没有新加的药，或者停掉的药？',
    guide: '新加药常是过敏/肝损/出血的嫌疑对象。记「药名 + 哪天开始」。',
    why: '新加药是药疹、药物性肝损、出血事件最常见的可疑因素。',
  },
  {
    key: 'labs',
    label: '近期化验',
    tier: 'T2',
    section: 'labs',
    ask: '手头有最近的化验单吗？血常规、肝肾功能、凝血、电解质。',
    guide: '拍照让 AI 读即可；只记**这张单子上真实印着的数值**，不要用"正常/不正常"替代数字。',
    why: '基线值决定「这次的结果是新的变化还是老样子」。',
  },
  {
    key: 'identity.blood_type',
    label: '血型',
    tier: 'T2',
    section: 'identity',
    ask: '知道血型吗？',
    guide: '不知道完全没关系，急诊会现场验，我们标「未记录」。',
    why: '大出血时能省一步配型核对（但绝不替代院内交叉配血）。',
  },
  {
    key: 'history.infection_flags',
    label: '感染 / 耐药菌背景',
    tier: 'T2',
    section: 'history',
    ask: '住院期间有没有被单独隔离过，或者医生反复强调过消毒、耐药菌（CRE、MRSA）这类事？',
    guide: '家属记不住名词，用场景问：单独病房、反复洗手提醒、专门的警示牌。',
    why: '接诊时决定是否需要接触隔离与经验性抗生素选择。',
  },
  {
    key: 'contacts.preferred_hospital',
    label: '常去的医院 / 目标医院',
    tier: 'T2',
    section: 'contact',
    ask: '平时去哪家医院看？如果现在要去急诊，打算去哪家？',
    guide: '帮他想清楚「夜间突发该去哪、那家有没有对应的专科（卒中中心、胸痛中心、急诊内镜）」。',
    why: '就近 + 有对应救治能力，比"最好的医院"更重要。',
  },
];

/** 某一档的必录字段（该档及其以下累积）。 */
export function fieldsForTier(tier) {
  const idx = TIERS.indexOf(tier);
  if (idx < 0) throw new Error(`未知档位：${tier}（只接受 ${TIERS.join(' / ')}）`);
  return FIELDS.filter((f) => TIERS.indexOf(f.tier) <= idx);
}

/** 某一档的字段 key 列表。 */
export function keysForTier(tier) {
  return fieldsForTier(tier).map((f) => f.key);
}

/** key → 字段定义。 */
export const FIELD_BY_KEY = new Map(FIELDS.map((f) => [f.key, f]));

/** 按 section 分组（保持 FIELDS 原始顺序）。 */
export const SECTION_ORDER = ['identity', 'allergy', 'meds', 'complaint', 'history', 'vitals', 'labs', 'redlines', 'contact'];

export const SECTION_TITLES = {
  identity: '身份',
  allergy: '过敏（用药前必看）',
  meds: '当前用药',
  complaint: '这次怎么了',
  history: '既往与基础病',
  vitals: '最近的生命体征',
  labs: '近期化验',
  redlines: '医生交代过的事',
  contact: '就医去向',
};
