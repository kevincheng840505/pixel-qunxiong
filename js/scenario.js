// 起始劇本：依各年代大事件設定勢力、領地、武將與兵力。不碰畫面。
import { initItems } from './items.js';
// 190 年為基本劇本（data.js 的原始資料）；其他年份在基本劇本上覆寫。
import * as R from './rules.js';
import { FACTIONS, ALL_FACTIONS, cityId } from './data.js';
import { STORY } from './story.js';

const BASE = Object.fromEntries(FACTIONS.map(f => [f.id, { difficulty: f.difficulty, blurb: f.blurb }]));

const N_ALL = '薊 北平 南皮 晉陽 上黨 河東 平原 北海 東萊港 井陘關 陳留 濮陽 白馬津 倉亭津 譙 小沛 下邳 廣陵 壽春 合肥 汝南 虎牢關 孟津 弘農 潼關 武關';
const troops = (list, n) => Object.fromEntries(list.split(' ').map(x => [x, n]));
// 各劇本累積的劇情旗標
const F207 = { qianfu: true, lianhuan: true, caosong: true, tianzi: 'cao', jiangdong: 'sun', yuxi: 'cao', lubu_yan: true, xuzhou: 'liu', yuanshu_emp: true, zhaoyun: true, sunjian_dead: true, baima: true, xuyou: true, guandu: true, wolong: true };
const F219 = { ...F207, chibi: true, sunliu: true, jingzhou_cao: 'cao', sangu: true, jingzhou_loan: 'liu', zhaoqin: true, zhouyu_dead: true, tongguan: true, ruchuan: 'liu', luofeng: true, chengdu: 'liu', weiwang: true, xiaoyao: true };
const F225 = { ...F219, dingjun: true, hanzhong_king: 'liu', qijun: 'liu', guanyu_dead: 'sun', wei_emp: 'cao', shu_emp: 'liu', zhangfei_dead: true, yiling: true, baidi: 'liu' };
const F234 = { ...F225, nanzhong: 'liu', chushi: 'liu', jiangwei: true, jieting: true, kongcheng: true, wu_emp: 'sun' };
const F263 = { ...F234, wuzhang: true, tuogu: true, gaoping: 'cao', beifa: true };

// factions[fid]：ruler 君主；cities { 城名: 兵力 }（第一座為君主所在）；gens 武將（「名@城」指定駐地，否則在首城）
// at：在野武將改放到某城；past：開局前已發生的事件（y[1] 早於起始年者自動略過）
// wait { 事件: [年, 月] }：該事件最早於此時觸發；realm／rank 國號與爵位；heir 指定繼承人
export const SCENARIOS = [
  {
    id: '190', year: 190, month: 0, title: '群雄討董', event: '反董卓聯盟',
    desc: '董卓廢少帝、焚洛陽，關東諸侯共推袁紹為盟主，起兵討伐。',
    intro: '董卓挾天子據洛陽，關東諸侯組成<b>討董聯軍</b>。聯軍期間（至 191 年底）諸侯彼此停戰，可專心對付董卓、攻取中立據點或發展內政。',
  },
  {
    id: '194', year: 194, month: 0, title: '徐州之爭', event: '曹操東征・呂布襲兗州',
    desc: '董卓已死，李傕、郭汜挾持天子。曹操為報父仇東征徐州，陶謙病篤，呂布在一旁虎視眈眈。',
    intro: '董卓已死，天子落入李傕、郭汜之手。曹操之父在徐州遇害，曹操誓報此仇；陶謙年老病重，正尋託付徐州之人；漂泊無依的呂布與陳宮暗中聯絡。江東則有孫策寄身袁術麾下，等待渡江的時機。',
    emperor: 'dong',
    flags: { qianfu: true, lianhuan: true, caosong: true, yuxi: 'sun', zhaoyun: true, sunjian_dead: true },
    past: ['caosong'],
    factions: {
      cao: { ruler: '曹操', gold: 900, food: 4000, difficulty: '普通', blurb: '新得兗州，收編青州兵三十萬。父仇未報，與陶謙勢不兩立。',
        cities: { 陳留: 13000, 濮陽: 8000, 譙: 5000, 倉亭津: 2000 },
        gens: ['夏侯惇', '夏侯淵', '曹仁', '曹洪', '典韋', '荀彧', '樂進', '李典', '程昱', '陳宮@濮陽', '于禁', '滿寵', '曹昂'] },
      tao: { ruler: '陶謙', gold: 900, food: 4500, difficulty: '困難', blurb: '徐州牧，年老多病。曹操大軍壓境，急需援手。',
        cities: { 下邳: 9000, 小沛: 4000, 廣陵: 5000 },
        gens: ['糜竺', '陳登@廣陵', '臧霸@小沛'] },
      liu: { ruler: '劉備', gold: 500, food: 2000, difficulty: '困難', blurb: '平原相，兵微將寡。徐州告急，正是仁義揚名之時。',
        cities: { 平原: 6000 },
        gens: ['關羽', '張飛', '簡雍', '孫乾', '關平'] },
      yuans: { ruler: '袁紹', gold: 1600, food: 7000, difficulty: '簡單', blurb: '冀州牧，與公孫瓚爭奪河北，兵精糧足。',
        cities: { 鄴: 18000, 南皮: 10000, 晉陽: 6000, 井陘關: 4000, 白馬津: 3000 },
        gens: ['顏良', '文醜@南皮', '田豐', '沮授', '審配@南皮', '張郃', '高覽@南皮', '麴義', '逢紀', '郭圖@晉陽', '許攸', '袁譚@南皮', '袁尚'] },
      gong: { ruler: '公孫瓚', gold: 900, food: 3500, difficulty: '普通', blurb: '界橋一敗後退守幽州，白馬義從仍是天下強騎。',
        cities: { 薊: 14000, 北平: 8000 },
        gens: ['田楷@北平', '單經@北平', '公孫續', '關靖'] },
      yuanh: { ruler: '袁術', gold: 1400, food: 6500, difficulty: '簡單', blurb: '盤據淮南，坐擁壽春富庶之地，覬覦帝位。',
        cities: { 壽春: 12000, 汝南: 8000, 合肥: 4000, 濡須口: 2500 },
        gens: ['紀靈', '張勳', '橋蕤@汝南', '閻象', '楊弘', '雷薄@汝南', '陳蘭@合肥'] },
      sun: { ruler: '孫策', gold: 400, food: 1800, difficulty: '困難', blurb: '孫堅之子，年方二十，寄身袁術。手握玉璽，志在江東。',
        cities: { 廬江: 5000 },
        gens: ['程普', '黃蓋', '韓當', '朱治'] },
      biao: { ruler: '劉表', gold: 1400, food: 6500, difficulty: '普通', blurb: '坐保荊襄九郡，殺孫堅後與江東結下深仇。',
        cities: { 襄陽: 14000, 江陵: 8000, 江夏: 7000, 長沙: 6000, 武陵: 3000, 零陵: 3000, 桂陽: 3000, 江津: 2000, 夏口: 2500, 巴丘: 1500, 夷陵關: 3000 },
        gens: ['蔡瑁', '蒯良', '蒯越', '黃祖@江夏', '文聘@江陵', '黃忠@長沙', '張允@江夏', '劉琦'] },
      dong: { ruler: '李傕', gold: 1200, food: 5000, difficulty: '普通', blurb: '董卓舊部，挾持天子據長安，與郭汜明爭暗鬥。',
        cities: { 長安: 14000, 弘農: 5000, 潼關: 6000, 武關: 3000, 散關: 2500 },
        gens: ['郭汜', '樊稠@弘農', '張濟@弘農', '張繡@武關', '賈詡'] },
      ma: { ruler: '馬騰', gold: 700, food: 3500, difficulty: '普通', blurb: '雄踞西涼，羌胡畏服，鐵騎驍勇。',
        cities: { 武威: 6000, 天水: 5000, 安定: 4000 },
        gens: ['馬超', '韓遂', '龐德@天水'] },
      yan: { ruler: '劉焉', gold: 1200, food: 6000, difficulty: '簡單', blurb: '益州牧，閉關自守天府之國。年事已高。',
        cities: { 成都: 10000, 梓潼: 4000, 江州: 5000, 永安: 3000, 劍閣: 4000 },
        gens: ['劉璋', '張任', '黃權@梓潼', '嚴顏@江州', '張松', '法正'] },
      zl: { ruler: '張魯', gold: 600, food: 3000, difficulty: '普通', blurb: '五斗米道師君，據漢中以鬼道教民。',
        cities: { 漢中: 6000, 陽平關: 3000 },
        gens: ['閻圃'] },
    },
    at: { 呂布: '上黨', 張遼: '上黨', 高順: '上黨', 貂蟬: '上黨', 趙雲: '南皮' },
    troops: { 洛陽: 1500, 虎牢關: 2000 },
    relations: [['cao', 'tao', -60], ['cao', 'yuans', 40], ['liu', 'gong', 60], ['liu', 'tao', 30], ['yuans', 'gong', -50], ['yuans', 'yuanh', -30],
      ['sun', 'yuanh', 50], ['biao', 'sun', -40], ['biao', 'yuanh', -20], ['cao', 'yuanh', -40], ['dong', 'ma', 10], ['yan', 'zl', -20]],
  },
  {
    id: '200', year: 200, month: 1, title: '官渡之戰', event: '袁曹決戰・千里走單騎',
    desc: '曹操挾天子據許都，袁紹盡有河北四州，兩強決戰於官渡。關羽暫棲曹營，劉備投奔袁紹後轉戰汝南。',
    intro: '袁紹盡有冀、青、幽、并四州，率十萬大軍南下；曹操奉天子都許，兵力遠遜。劉備兵敗徐州，關羽為護二嫂暫棲曹營，約定一知兄長下落便辭去。江東小霸王孫策正欲北襲許都。',
    emperor: 'cao',
    flags: { qianfu: true, lianhuan: true, caosong: true, tianzi: 'cao', jiangdong: 'sun', yuxi: 'cao', lubu_yan: true, xuzhou: 'liu', yuanshu_emp: true, zhaoyun: true, sunjian_dead: true, guanyu_cao: 'cao' },
    past: ['zhujiu', 'yidai', 'yijing', 'tushan', 'baimen'],
    factions: {
      cao: { ruler: '曹操', gold: 2000, food: 9000, difficulty: '困難', blurb: '奉天子以令不臣，四面受敵，糧草吃緊，只能以寡擊眾。',
        cities: { 許昌: 18000, 陳留: 12000, 濮陽: 10000, 白馬津: 6000, 譙: 5000, 小沛: 7000, 下邳: 10000, 廣陵: 6000, 壽春: 7000, 合肥: 4000, 宛: 8000, 洛陽: 8000, 虎牢關: 6000, 孟津: 3000, 弘農: 5000, 長安: 8000, 潼關: 5000, 武關: 3000, 河東: 5000 },
        gens: ['夏侯惇@濮陽', '夏侯淵@陳留', '曹仁', '曹洪', '荀彧', '樂進@白馬津', '李典@陳留', '程昱@濮陽', '于禁@白馬津', '滿寵', '郭嘉', '荀攸', '許褚', '張遼@白馬津', '徐晃@陳留',
          '臧霸@下邳', '陳登@廣陵', '賈詡@宛', '張繡@宛', '關羽@白馬津', '王朗'] },
      yuans: { ruler: '袁紹', gold: 2500, food: 12000, difficulty: '簡單', blurb: '四世三公，帶甲十萬，謀臣如雨、猛將如雲，只差一個決斷。',
        cities: { 鄴: 22000, 倉亭津: 8000, 南皮: 12000, 平原: 10000, 北海: 7000, 東萊港: 2000, 薊: 12000, 北平: 8000, 晉陽: 8000, 上黨: 6000, 井陘關: 5000 },
        gens: ['顏良@倉亭津', '文醜@倉亭津', '田豐', '沮授', '審配', '張郃', '高覽', '逢紀', '郭圖', '許攸', '袁譚@平原', '袁尚'] },
      liu: { ruler: '劉備', gold: 500, food: 2000, difficulty: '困難', blurb: '兵敗徐州，暫依袁紹，與汝南黃巾合兵。結義兄弟散落四方。',
        cities: { 汝南: 6000 },
        gens: ['張飛', '趙雲', '簡雍', '孫乾', '糜竺', '關平', '陳到'] },
      sun: { ruler: '孫策', gold: 1300, food: 6000, difficulty: '普通', blurb: '平定江東六郡，英氣蓋世，正欲趁袁曹相爭北襲許都。',
        cities: { 吳: 12000, 會稽: 8000, 秣陵: 8000, 京口: 4000, 廬江: 6000, 豫章: 6000, 柴桑: 4000, 句章港: 2000, 濡須口: 3000 },
        gens: ['孫權', '周瑜@柴桑', '程普@廬江', '黃蓋@柴桑', '韓當', '朱治', '張昭', '張紘', '太史慈@豫章', '蔣欽', '周泰', '呂蒙@廬江', '魯肅', '虞翻@會稽', '顧雍@會稽'] },
      biao: { ruler: '劉表', gold: 1800, food: 8000, difficulty: '簡單', blurb: '荊州沃野千里，帶甲十餘萬，卻坐觀成敗。',
        cities: { 襄陽: 16000, 新野: 4000, 江陵: 10000, 江夏: 8000, 長沙: 7000, 武陵: 4000, 零陵: 4000, 桂陽: 4000, 江津: 2500, 夏口: 3000, 巴丘: 2000, 夷陵關: 3000 },
        gens: ['蔡瑁', '蒯良', '蒯越', '黃祖@江夏', '文聘@江陵', '黃忠@長沙', '張允@江夏', '劉琦'] },
      yan: { ruler: '劉璋', gold: 1500, food: 7000, difficulty: '普通', blurb: '繼父劉焉為益州牧，性情寬柔，與張魯不和。',
        cities: { 成都: 12000, 梓潼: 5000, 江州: 7000, 永安: 4000, 劍閣: 5000 },
        gens: ['張任', '黃權@梓潼', '嚴顏@江州', '張松', '法正'] },
      zl: { ruler: '張魯', gold: 700, food: 3500, difficulty: '普通', blurb: '殺劉璋之母弟，與益州結仇，據漢中自守。',
        cities: { 漢中: 8000, 陽平關: 5000 },
        gens: ['閻圃'] },
      ma: { ruler: '馬騰', gold: 900, food: 4000, difficulty: '普通', blurb: '名義上歸附朝廷，與韓遂時戰時和。',
        cities: { 武威: 7000, 天水: 6000, 安定: 5000, 散關: 3000 },
        gens: ['馬超', '韓遂', '龐德@天水'] },
    },
    at: { 甘寧: '江夏', 陸遜: '吳' },
    relations: [['cao', 'yuans', -60], ['liu', 'yuans', 50], ['liu', 'cao', -60], ['biao', 'yuans', 30], ['biao', 'sun', -50], ['ma', 'cao', 20], ['yan', 'zl', -60], ['sun', 'cao', -10]],
    alliances: [['liu', 'yuans']],
    truces: [['cao', 'ma', 12], ['cao', 'biao', 6]],
  },
  {
    id: '207', year: 207, month: 0, title: '三顧茅廬', event: '臥龍出山・赤壁前夕',
    desc: '曹操掃平河北，一統北方；劉備寄居新野，求賢若渴；孫權坐鎮江東，劍指黃祖。',
    intro: '官渡之後，曹操盡滅袁氏，北方一統，下一步就是南下荊州。劉備寄身劉表，屯兵新野，年近半百仍一事無成，聽聞隆中有臥龍先生。孫權繼承父兄基業，與殺父仇人黃祖對峙江夏。天下大勢，將在赤壁一戰底定。',
    emperor: 'cao',
    flags: { qianfu: true, lianhuan: true, caosong: true, tianzi: 'cao', jiangdong: 'sun', yuxi: 'cao', lubu_yan: true, xuzhou: 'liu', yuanshu_emp: true, zhaoyun: true, sunjian_dead: true, baima: true, xuyou: true, guandu: true, wolong: true },
    past: ['tanxi', 'tushan', 'baimen'],
    factions: {
      cao: { ruler: '曹操', gold: 4000, food: 20000, difficulty: '簡單', blurb: '統一北方，挾天子、擁百萬之眾，天下已得其半。',
        cities: { 鄴: 25000, 許昌: 18000, 陳留: 12000, 濮陽: 10000, 白馬津: 4000, 倉亭津: 4000, 南皮: 12000, 平原: 9000, 北海: 7000, 東萊港: 2000, 薊: 12000, 北平: 8000, 晉陽: 9000, 上黨: 6000, 井陘關: 5000,
          譙: 6000, 小沛: 6000, 下邳: 10000, 廣陵: 7000, 壽春: 10000, 合肥: 8000, 汝南: 9000, 宛: 14000, 洛陽: 12000, 虎牢關: 6000, 孟津: 3000, 弘農: 6000, 長安: 12000, 潼關: 7000, 武關: 4000, 河東: 6000 },
        gens: ['夏侯惇@許昌', '夏侯淵@長安', '曹仁@宛', '曹洪@許昌', '荀彧@許昌', '樂進@宛', '李典@合肥', '程昱@濮陽', '于禁@宛', '滿寵@汝南', '郭嘉', '荀攸', '許褚', '張遼@合肥', '徐晃@洛陽',
          '張郃', '高覽@南皮', '臧霸@下邳', '賈詡@許昌', '張繡@宛', '王朗@許昌', '曹丕'] },
      liu: { ruler: '劉備', gold: 400, food: 1500, difficulty: '困難', blurb: '寄居新野，關張趙俱在，卻苦無良謀。髀肉復生，壯志未酬。',
        cities: { 新野: 6000 },
        gens: ['關羽', '張飛', '趙雲', '簡雍', '孫乾', '糜竺', '關平', '周倉', '陳到', '徐庶'] },
      sun: { ruler: '孫權', gold: 2000, food: 9000, difficulty: '普通', blurb: '坐領江東六郡，周瑜、魯肅輔佐，欲西取江夏、報殺父之仇。',
        cities: { 吳: 14000, 柴桑: 9000, 會稽: 9000, 秣陵: 10000, 京口: 6000, 廬江: 7000, 豫章: 7000, 句章港: 2500, 濡須口: 4000 },
        gens: ['周瑜@柴桑', '程普@柴桑', '黃蓋@柴桑', '韓當@廬江', '朱治', '張昭', '張紘@秣陵', '魯肅@柴桑', '呂蒙@柴桑', '蔣欽@廬江', '周泰@濡須口', '陸遜@會稽', '虞翻@會稽', '顧雍', '凌統@柴桑'] },
      biao: { ruler: '劉表', gold: 2200, food: 10000, difficulty: '普通', blurb: '年老多病，劉琦、劉琮二子爭嗣，蔡瑁掌兵權。',
        cities: { 襄陽: 18000, 江陵: 12000, 江夏: 9000, 長沙: 7000, 武陵: 4000, 零陵: 4000, 桂陽: 4000, 江津: 3000, 夏口: 4000, 巴丘: 2500, 夷陵關: 3500 },
        gens: ['蔡瑁', '蒯良', '蒯越', '黃祖@江夏', '文聘@江陵', '黃忠@長沙', '張允@江夏', '劉琦', '劉琮'] },
      yan: { ruler: '劉璋', gold: 1600, food: 8000, difficulty: '普通', blurb: '坐擁天府之國，闇弱無威，張松、法正暗懷異志。',
        cities: { 成都: 13000, 梓潼: 6000, 江州: 8000, 永安: 4000, 劍閣: 6000 },
        gens: ['張任', '黃權@梓潼', '嚴顏@江州', '張松', '法正'] },
      zl: { ruler: '張魯', gold: 800, food: 4000, difficulty: '困難', blurb: '雄據漢中近三十年，北有曹操，南有劉璋。',
        cities: { 漢中: 9000, 陽平關: 6000 },
        gens: ['閻圃'] },
      ma: { ruler: '馬騰', gold: 1000, food: 4500, difficulty: '困難', blurb: '曹操徵召入朝在即，馬超、韓遂各擁兵馬。',
        cities: { 武威: 8000, 天水: 7000, 安定: 6000, 散關: 3000 },
        gens: ['馬超@天水', '韓遂', '龐德@天水'] },
    },
    at: { 甘寧: '江夏', 魏延: '長沙', 李嚴: '江陵' },
    relations: [['cao', 'liu', -60], ['liu', 'biao', 60], ['sun', 'biao', -60], ['cao', 'ma', 20], ['yan', 'zl', -60], ['cao', 'biao', -30], ['cao', 'sun', -10]],
    alliances: [['liu', 'biao']],
    truces: [['cao', 'ma', 12]],
  },
  {
    id: '219', year: 219, month: 0, title: '荊州之戰', event: '定軍山・水淹七軍・敗走麥城',
    desc: '劉備北取漢中，與曹操決戰定軍山；關羽北伐襄樊，威震華夏；孫權覬覦荊州，呂蒙白衣渡江在即。',
    intro: '赤壁之後十年，天下三分之勢已成。曹操進位魏王，劉備據有益州、荊州，正與夏侯淵爭奪漢中；關羽鎮守江陵，伺機北伐；孫權與劉備因荊州之爭貌合神離。這一年，三國的命運都將改寫。',
    emperor: 'cao',
    flags: F219,
    past: ['tushan', 'baimen', 'shizi'],
    wait: { hzwang: [219, 7], qijun: [219, 8], maicheng: [219, 11] },
    factions: {
      cao: { ruler: '曹操', realm: '魏', rank: 2, heir: '曹丕', gold: 5000, food: 24000, difficulty: '簡單', blurb: '魏王曹操據有天下三分之二，但漢中、襄樊兩面告急，年事已高。',
        cities: { 鄴: 24000, 許昌: 18000, 洛陽: 14000, 長安: 15000, 漢中: 14000, 襄陽: 16000, 新野: 6000, 宛: 14000, 天水: 8000, 安定: 6000, 武威: 7000, 散關: 5000, ...troops(N_ALL, 6000), 合肥: 14000 },
        gens: ['夏侯惇@許昌', '夏侯淵@漢中', '張郃@漢中', '郭淮@漢中', '曹仁@襄陽', '滿寵@襄陽', '文聘@襄陽', '徐晃@宛', '于禁@宛', '龐德@宛', '張遼@合肥', '臧霸@廣陵', '曹洪@長安', '曹真@長安', '許褚',
          '賈詡@許昌', '程昱@許昌', '司馬懿', '陳群@許昌', '曹丕', '曹植', '曹叡', '夏侯霸@長安', '徐庶@洛陽', '王朗@許昌', '劉琮@許昌'] },
      liu: { ruler: '劉備', gold: 2200, food: 12000, difficulty: '普通', blurb: '跨有荊益，五虎上將俱在。漢中一戰若勝，即可進位漢中王。',
        cities: { 陽平關: 14000, 成都: 15000, 劍閣: 6000, 梓潼: 6000, 江州: 8000, 永安: 5000, 越巂: 3000, 建寧: 3000, 永昌: 2500, 上庸: 4000, 江陵: 16000, 江津: 4000, 夷陵關: 4000, 武陵: 5000, 零陵: 5000 },
        gens: ['法正', '黃忠', '趙雲', '黃權', '王平', '魏延@劍閣', '張飛@劍閣', '馬超@劍閣', '馬岱@劍閣', '諸葛亮@成都', '蔣琬@成都', '費禕@成都', '馬謖@成都', '糜竺@成都', '李嚴@江州', '嚴顏@江州', '陳到@永安',
          '關羽@江陵', '關平@江陵', '周倉@江陵', '廖化@江陵', '馬良@江陵', '關興@成都', '張苞@成都'] },
      sun: { ruler: '孫權', gold: 2500, food: 12000, difficulty: '普通', blurb: '坐擁江東，湘水劃界後與劉備貌合神離。呂蒙、陸遜正謀奪荊州。',
        cities: { 秣陵: 14000, 吳: 12000, 會稽: 9000, 京口: 7000, 句章港: 3000, 廬江: 8000, 濡須口: 9000, 豫章: 7000, 柴桑: 9000, 夏口: 6000, 江夏: 9000, 長沙: 8000, 桂陽: 5000, 巴丘: 6000 },
        gens: ['呂蒙@巴丘', '陸遜@巴丘', '潘璋@巴丘', '朱然@江夏', '甘寧@濡須口', '周泰@濡須口', '徐盛@濡須口', '蔣欽@柴桑', '丁奉', '諸葛瑾@柴桑', '張昭', '顧雍@吳', '虞翻@會稽', '韓當@長沙', '朱治@吳', '孫尚香'] },
    },
    at: { 劉璋: '江陵' },
    relations: [['cao', 'liu', -60], ['liu', 'sun', 10], ['cao', 'sun', 0]],
    alliances: [['liu', 'sun']],
    truces: [['cao', 'sun', 12]],
  },
  {
    id: '225', year: 225, month: 0, title: '諸葛亮南征', event: '七擒孟獲・三國鼎立',
    desc: '曹丕篡漢稱帝，劉備白帝託孤。蜀漢由諸葛亮輔佐少主劉禪，南中孟獲作亂；吳蜀重修舊好，共拒曹魏。',
    intro: '漢朝已亡，曹丕稱帝於洛陽，劉備兵敗夷陵後病逝白帝城，十八歲的劉禪即位，大小政事皆決於丞相諸葛亮。南中蠻王孟獲聚眾反叛，諸葛亮決定親自南征，安定後方，再圖北伐。',
    emperor: null,
    flags: F225,
    past: ['tushan', 'baimen', 'nanman'],
    wait: { qiqin: [225, 3] },
    factions: {
      liu: { ruler: '劉禪', realm: '蜀', rank: 3, gold: 1500, food: 9000, difficulty: '困難', blurb: '夷陵新敗，國力疲弊，南中又起叛亂。全賴丞相諸葛亮支撐危局。',
        cities: { 成都: 16000, 漢中: 12000, 陽平關: 8000, 劍閣: 6000, 梓潼: 6000, 江州: 9000, 永安: 8000 },
        gens: ['諸葛亮', '蔣琬', '費禕', '馬謖', '譙周', '關興', '張苞', '馬岱', '趙雲@漢中', '魏延@漢中', '王平@漢中', '廖化@江州', '李嚴@永安', '陳到@永安'] },
      cao: { ruler: '曹丕', realm: '魏', rank: 3, gold: 5000, food: 25000, difficulty: '簡單', blurb: '受禪稱帝，坐擁中原九州。欲乘吳蜀新敗，一舉南下。',
        cities: { 洛陽: 20000, 許昌: 18000, 鄴: 20000, 長安: 16000, 襄陽: 15000, 新野: 6000, 宛: 14000, 上庸: 6000, 天水: 9000, 安定: 7000, 武威: 8000, 散關: 6000, ...troops(N_ALL, 6500), 合肥: 15000 },
        gens: ['司馬懿', '陳群', '曹洪', '許褚', '黃權', '徐庶', '曹真@長安', '張郃@長安', '郭淮@天水', '夏侯霸@長安', '徐晃@宛', '文聘@襄陽', '滿寵@合肥', '臧霸@廣陵', '王朗@許昌', '曹植@陳留', '曹叡@鄴', '司馬師@許昌', '曹爽@許昌', '劉琮@許昌'] },
      sun: { ruler: '孫權', realm: '吳', rank: 2, gold: 3000, food: 14000, difficulty: '普通', blurb: '夷陵大勝，盡得荊州。吳王孫權與蜀重修舊好，北拒曹魏。',
        cities: { 秣陵: 15000, 吳: 12000, 會稽: 10000, 京口: 8000, 句章港: 3000, 廬江: 9000, 濡須口: 10000, 豫章: 7000, 柴桑: 9000, 夏口: 10000, 江夏: 10000, 長沙: 8000, 桂陽: 5000, 零陵: 5000, 武陵: 6000, 巴丘: 5000, 江津: 5000, 江陵: 15000, 夷陵關: 8000 },
        gens: ['陸遜@夏口', '諸葛瑾@江陵', '朱然@江陵', '潘璋@夷陵關', '徐盛@濡須口', '周泰@濡須口', '丁奉@濡須口', '韓當@江夏', '張昭', '顧雍', '虞翻@會稽', '孫尚香'] },
      meng: { ruler: '孟獲', gold: 600, food: 4000, difficulty: '困難', blurb: '南中蠻王，與雍闓等豪帥起兵反蜀，據險自守。',
        cities: { 建寧: 7000, 越巂: 5000, 永昌: 4000 },
        gens: ['祝融'] },
    },
    relations: [['cao', 'liu', -60], ['cao', 'sun', -30], ['liu', 'sun', 30], ['liu', 'meng', -50]],
    alliances: [['liu', 'sun']],
  },
  {
    id: '234', year: 234, month: 1, title: '五丈原', event: '最後的北伐・星落五丈原',
    desc: '諸葛亮第五次北伐，屯兵五丈原，與司馬懿對峙渭水。孫權同時出兵合肥，三國最後的大決戰。',
    intro: '七擒孟獲、六出祁山，諸葛亮已五度北伐。這一次他以木牛流馬運糧，屯田五丈原，與司馬懿隔渭水相持。吳帝孫權約定同時攻魏。然而丞相積勞成疾，蜀漢的命運，都繫於這最後一戰。',
    emperor: null,
    flags: F234,
    past: ['tushan', 'baimen'],
    wait: { wuzhang: [234, 8] },
    factions: {
      liu: { ruler: '劉禪', realm: '蜀', rank: 3, gold: 2000, food: 14000, difficulty: '困難', blurb: '丞相親率十萬大軍北伐，蜀中精銳盡出，糧草全靠木牛流馬。',
        cities: { 漢中: 18000, 陽平關: 12000, 成都: 14000, 劍閣: 6000, 梓潼: 6000, 江州: 8000, 永安: 8000, 越巂: 4000, 建寧: 5000, 永昌: 4000 },
        gens: ['諸葛亮', '魏延', '姜維', '馬岱', '費禕', '王平@陽平關', '廖化@陽平關', '蔣琬@成都', '譙周@成都', '關興@成都', '孟獲@建寧'] },
      cao: { ruler: '曹叡', realm: '魏', rank: 3, gold: 5000, food: 26000, difficulty: '普通', blurb: '明帝曹叡在位，司馬懿堅壁不出，以待蜀軍糧盡。',
        cities: { 洛陽: 20000, 長安: 20000, 散關: 10000, 天水: 10000, 安定: 7000, 武威: 8000, 許昌: 16000, 鄴: 18000, 襄陽: 15000, 新野: 6000, 宛: 14000, 上庸: 6000, ...troops(N_ALL, 6500), 合肥: 16000 },
        gens: ['陳群', '黃權', '徐庶', '曹爽', '司馬懿@長安', '司馬師@長安', '司馬昭@長安', '郭淮@散關', '夏侯霸@天水', '鄧艾@長安', '滿寵@合肥'] },
      sun: { ruler: '孫權', realm: '吳', rank: 3, gold: 3000, food: 15000, difficulty: '普通', blurb: '吳大帝孫權與蜀並尊二帝，約定同時出兵，親征合肥新城。',
        cities: { 秣陵: 15000, 濡須口: 14000, 廬江: 10000, 吳: 12000, 會稽: 10000, 京口: 8000, 句章港: 3000, 豫章: 7000, 柴桑: 9000, 夏口: 12000, 江夏: 10000, 長沙: 8000, 桂陽: 5000, 零陵: 5000, 武陵: 6000, 巴丘: 5000, 江津: 5000, 江陵: 15000, 夷陵關: 8000 },
        gens: ['丁奉@濡須口', '張昭', '顧雍', '孫尚香', '陸遜@夏口', '諸葛瑾@江陵', '朱然@江陵', '潘璋@夷陵關'] },
    },
    at: { 李嚴: '江州' },
    relations: [['cao', 'liu', -70], ['cao', 'sun', -50], ['liu', 'sun', 40]],
    alliances: [['liu', 'sun']],
  },
  {
    id: '263', year: 263, month: 0, title: '滅蜀之戰', event: '鍾會伐蜀・偷渡陰平',
    desc: '司馬昭專魏國之政，遣鍾會、鄧艾大舉伐蜀；姜維屯沓中、守劍閣，蜀漢危在旦夕。三國歸晉的序幕就此揭開。',
    intro: '諸葛亮死後近三十年，姜維九伐中原，蜀中國力日漸疲弊。魏國大權早已落入司馬氏手中，司馬昭命鍾會率十餘萬大軍取漢中，鄧艾自隴西進兵。吳主孫休坐觀其變。這是三國時代的最後一章。',
    emperor: null,
    flags: F263,
    past: ['tushan', 'baimen'],
    wait: { yinping: [263, 10] },
    factions: {
      liu: { ruler: '劉禪', realm: '蜀', rank: 3, gold: 1200, food: 8000, difficulty: '困難', blurb: '後主昏庸，宦官黃皓弄權。唯有姜維據劍閣天險，獨撐危局。',
        cities: { 成都: 12000, 劍閣: 14000, 陽平關: 10000, 漢中: 10000, 梓潼: 6000, 江州: 7000, 永安: 6000, 越巂: 4000, 建寧: 5000, 永昌: 4000 },
        gens: ['譙周', '姜維@陽平關', '廖化@陽平關'] },
      cao: { ruler: '司馬昭', realm: '魏', rank: 3, heir: '司馬炎', gold: 6000, food: 30000, difficulty: '簡單', blurb: '晉公司馬昭權傾朝野，篡魏只差一步。伐蜀之功，將為司馬氏代魏鋪路。',
        cities: { 洛陽: 22000, 長安: 22000, 散關: 12000, 天水: 12000, 安定: 7000, 武威: 8000, 許昌: 16000, 鄴: 18000, 襄陽: 16000, 新野: 6000, 宛: 14000, 上庸: 7000, ...troops(N_ALL, 7000), 合肥: 16000 },
        gens: ['司馬炎', '羊祜', '鍾會@長安', '杜預@長安', '鄧艾@天水', '王濬@宛'] },
      sun: { ruler: '孫休', realm: '吳', rank: 3, gold: 2500, food: 13000, difficulty: '普通', blurb: '吳景帝孫休剷除權臣孫綝，勵精圖治。陸抗鎮守荊州，可救蜀，也可取蜀。',
        cities: { 秣陵: 14000, 吳: 11000, 會稽: 9000, 京口: 7000, 句章港: 3000, 廬江: 8000, 濡須口: 10000, 豫章: 7000, 柴桑: 8000, 夏口: 9000, 江夏: 9000, 長沙: 7000, 桂陽: 5000, 零陵: 5000, 武陵: 6000, 巴丘: 5000, 江津: 5000, 江陵: 14000, 夷陵關: 8000 },
        gens: ['丁奉', '孫皓@會稽', '陸抗@江陵'] },
    },
    relations: [['cao', 'liu', -70], ['cao', 'sun', -40], ['liu', 'sun', 20]],
    alliances: [['liu', 'sun']],
  },
];


// ---------- 假想劇本 ----------
// fic: true 會在選單上標示「假想」，並強制關閉歷史劇情；
// life { 武將: [生年, 卒年] } 改寫生卒年；build(s) 則是在 190 年的基本局面上直接改造。
const HIST = SCENARIOS.slice();
const s200 = HIST.find(x => x.id === '200');
const shuffle = (s, a) => { for (let i = a.length - 1; i > 0; i--) { const j = R.randInt(s, 0, i); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const setLife = (s, g, born, died) => { if (born != null) g.born = born; if (died != null) g.died = died; (s.life = s.life || {})[g.id] = [g.born, g.died]; };
function freeForAll(s) {
  s.coalition = null; s.opt.story = 'off';
  for (const f of Object.values(s.factions)) { f.truce = {}; f.alliance = {}; for (const k in f.relations) f.relations[k] = 0; }
}
// 各武將在史實劇本裡最常效力的勢力
function affiliations() {
  const cnt = {};
  for (const sc of HIST) for (const [fid, o] of Object.entries(sc.factions || {})) for (const n of [o.ruler, ...(o.gens || [])]) { const name = split(n)[0]; ((cnt[name] = cnt[name] || {})[fid] = (cnt[name][fid] || 0) + 1); }
  return Object.fromEntries(Object.entries(cnt).map(([n, c]) => [n, Object.entries(c).sort((a, b) => b[1] - a[1])[0][0]]));
}
function buildAllstar(s) {
  freeForAll(s);
  // 所有武將都正當盛年
  for (const g of s.generals) { setLife(s, g, Math.min(g.born, 172), Math.max(g.died, 224 + (g.id * 37) % 45)); g.lock = 0; if (g.status === 'unborn' || g.status === 'dead') { g.status = 'hidden'; g.faction = null; g.loyalty = 0; } }
  // 後來才崛起的勢力也登場：取它第一次出現的劇本的君主與首城
  for (const sc of HIST) for (const [fid, o] of Object.entries(sc.factions || {})) {
    const f = R.fac(s, fid);
    if (f.alive) continue;
    const c = R.city(s, cityId(Object.keys(o.cities)[0])), rl = s.generals.find(g => g.name === o.ruler);
    if (c.owner || !rl || (rl.faction && R.fac(s, rl.faction).ruler === rl.id)) continue;
    c.owner = fid; c.troops = Math.max(c.troops, 7000);
    f.alive = true; f.ruler = rl.id; rl.status = 'active'; rl.faction = fid; rl.city = c.id; rl.loyalty = 100; R.facName(s, fid);
  }
  const aff = affiliations();
  for (const g of s.generals) {
    if (g.status === 'active' && g.faction) continue;
    const fid = aff[g.name], f = fid && R.fac(s, fid), rl = f && f.alive && R.gen(s, f.ruler);
    if (!rl) continue;
    g.status = 'active'; g.faction = fid; g.city = rl.city; g.loyalty = 82 + R.randInt(s, 0, 12);
  }
}
function buildRandom(s) {
  freeForAll(s);
  const alive = Object.values(s.factions).filter(f => f.alive);
  for (const c of s.cities) c.owner = null;
  const spots = shuffle(s, s.cities.filter(c => c.kind === 'city'));
  alive.forEach((f, i) => {
    const c = spots[i]; c.owner = f.id; c.troops = 9000;
    for (const g of s.generals) if (g.status === 'active' && g.faction === f.id) g.city = c.id;
  });
  const rest = spots.slice(alive.length);
  for (const g of s.generals) if (g.status === 'hidden') g.city = rest[R.randInt(s, 0, rest.length - 1)].id;
}
const without = (o, keys) => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)));
SCENARIOS.push(
  {
    id: 'allstar', fic: true, year: 190, month: 0, title: '英雄集結', event: '假想・三國名將同時登場',
    desc: '假想劇本：不分年代，三國九十年間的名將全部正當盛年、同時登場。諸葛亮、司馬懿、陸遜、姜維都已在各家帳下，劉璋、張魯、馬騰、呂布等人也各據一方。沒有歷史劇情，純粹比誰能一統天下。',
    intro: '<b>假想劇本</b>：三國九十年間的名將不分年代，全部同時登場。這一局沒有歷史劇情，也沒有討董聯軍，各家一開始就可以互相攻伐。',
    build: buildAllstar,
  },
  {
    id: 'random', fic: true, year: 190, month: 0, title: '隨機天下', event: '假想・群雄隨機落腳',
    desc: '假想劇本：群雄各自只有一座隨機的城池，其餘全是中立據點，在野武將也散落各地。每次開局的位置都不同，沒有歷史劇情。',
    intro: '<b>假想劇本</b>：每家只有一座隨機的城，其餘據點全部中立。先搶下身邊的城池站穩腳步，再逐鹿天下。',
    build: buildRandom,
  },
  {
    ...s200, id: 'lubu', fic: true, title: '飛將未亡', event: '假想・呂布守住了下邳',
    desc: '假想劇本：白門樓那一夜，呂布聽了陳宮的話出城屯兵，下邳沒有陷落。官渡大戰在即，曹操的東面還釘著一頭猛虎，張遼、高順仍在呂布帳下。',
    intro: '<b>假想劇本</b>：呂布守住了下邳與小沛，陳宮、高順、張遼仍在帳下。曹操北有袁紹、東有呂布，腹背受敵。這一局沒有歷史劇情。',
    life: { 呂布: [null, 216], 陳宮: [null, 218], 高順: [null, 214] },
    factions: {
      ...s200.factions,
      cao: { ...s200.factions.cao, blurb: '北有袁紹十萬大軍，東有呂布虎視，腹背受敵。',
        cities: without(s200.factions.cao.cities, ['下邳', '小沛']),
        gens: s200.factions.cao.gens.filter(n => !['張遼@白馬津', '臧霸@下邳'].includes(n)) },
      lu: { ruler: '呂布', gold: 900, food: 4500, difficulty: '普通', blurb: '守住了徐州。袁曹相爭，正是飛將坐收漁利之時。',
        cities: { 下邳: 12000, 小沛: 7000 },
        gens: ['陳宮', '高順', '張遼@小沛', '臧霸'] },
    },
    relations: [...s200.relations, ['lu', 'cao', -70], ['lu', 'yuans', 20], ['lu', 'liu', -20]],
  },
);

export const scenarioById = id => SCENARIOS.find(x => x.id === id) || SCENARIOS[0];

// 選擇君主畫面用：劇本中的勢力一覽
export function scenarioFactions(sid) {
  const sc = scenarioById(sid);
  let ids = sc.factions ? Object.keys(sc.factions) : FACTIONS.map(f => f.id);
  if (sc.build) { const tmp = newScenarioGame(sid, FACTIONS[0].id, 1); ids = ALL_FACTIONS.map(f => f.id).filter(id => tmp.factions[id].alive); }
  return ids.map(id => {
    const def = ALL_FACTIONS.find(f => f.id === id), o = (sc.factions || {})[id] || {};
    return { ...def, ...BASE[id], ...(o.difficulty ? { difficulty: o.difficulty } : {}), ...(o.blurb ? { blurb: o.blurb } : {}), gold: o.gold || def.gold };
  });
}

const split = n => { const i = n.indexOf('@'); return i < 0 ? [n, null] : [n.slice(0, i), n.slice(i + 1)]; };

export function newScenarioGame(sid, player, seed, opt = {}) {
  const sc = scenarioById(sid);
  const s = R.newGame(player, seed, opt);
  s.scenario = sc.id;
  if (sc.factions) applyScenario(s, sc, player);
  if (sc.build) { sc.build(s); s.player = player; s.orders = R.calcOrders(s, player); s.log = []; R.log(s, `${sc.title}。你成為${R.fac(s, player).name}，逐鹿天下的時刻到了。`, 'big'); }
  if (sc.fic) s.opt.story = 'off';
  initItems(s);
  return s;
}

function applyScenario(s, sc, player) {
  s.player = player;
  s.year = sc.year; s.month = sc.month; s.season = Math.floor(sc.month / 3);
  s.coalition = null; s.emperor = sc.emperor || null; s.log = [];
  // 勢力
  for (const f of Object.values(s.factions)) {
    f.alive = false; f.truce = {}; f.alliance = {};
    for (const k in f.relations) f.relations[k] = 0;
    const def = ALL_FACTIONS.find(x => x.id === f.id);
    f.name = def.name; f.gold = def.gold; f.food = def.food;
  }
  // 城池：先全部中立（兵力取原始資料），再分配
  for (const c of s.cities) c.owner = null;
  for (const [n, t] of Object.entries(sc.troops || {})) R.city(s, cityId(n)).troops = t;
  for (const [n, [b, d]] of Object.entries(sc.life || {})) { const g = s.generals.find(x => x.name === n); if (g) setLife(s, g, b, d); }
  // 武將：依年代判定未成年、已故、在野
  for (const g of s.generals) {
    g.army = null; g.captor = null; g.acted = false;
    if (g.born + R.ADULT > sc.year) { g.status = 'unborn'; g.faction = null; }
    else if (g.died < sc.year) { g.status = 'dead'; g.faction = null; g.diedAt = g.died; }
    else { g.status = 'hidden'; g.faction = null; g.loyalty = 0; }
  }
  for (const [n, cn] of Object.entries(sc.at || {})) { const g = s.generals.find(x => x.name === n); if (g) g.city = cityId(cn); }
  for (const [fid, o] of Object.entries(sc.factions)) {
    const f = R.fac(s, fid);
    const names = Object.keys(o.cities);
    for (const n of names) { const c = R.city(s, cityId(n)); c.owner = fid; c.troops = Math.min(R.troopCapOf(c), o.cities[n]); }
    const home = cityId(names[0]);
    const place = (name, at, loyalty) => {
      const g = s.generals.find(x => x.name === name);
      if (!g) throw new Error(`劇本 ${sc.id}：找不到武將 ${name}`);
      if (g.status === 'dead' || g.status === 'unborn') throw new Error(`劇本 ${sc.id}：${name}在 ${sc.year} 年不在世（${g.born}～${g.died}）`);
      const cid = at ? cityId(at) : home;
      if (R.city(s, cid).owner !== fid) throw new Error(`劇本 ${sc.id}：${name}駐地${at}不屬於 ${fid}`);
      g.status = 'active'; g.faction = fid; g.city = cid; g.loyalty = loyalty;
      return g;
    };
    const rl = place(o.ruler, null, 100);
    f.alive = true; f.ruler = rl.id; f.realm = o.realm || ''; f.rank = o.rank || 0; f.heir = o.heir || null; R.facName(s, fid);
    if (o.gold != null) f.gold = o.gold;
    if (o.food != null) f.food = o.food;
    for (const n of o.gens || []) { const [name, at] = split(n); place(name, at, 80 + R.randInt(s, 0, 15)); }
  }
  // 外交
  for (const [a, b, v] of sc.relations || []) { R.fac(s, a).relations[b] = v; R.fac(s, b).relations[a] = v; }
  for (const [a, b] of sc.alliances || []) { R.fac(s, a).alliance[b] = true; R.fac(s, b).alliance[a] = true; }
  for (const [a, b, m] of sc.truces || []) { R.fac(s, a).truce[b] = m; R.fac(s, b).truce[a] = m; }
  // 劇情：開局前的事件視為已發生
  s.story = { done: {}, flags: { ...(sc.flags || {}) }, rec: [], pre: {}, wait: {} };
  // 某些事件在史實月份之前不觸發，避免開局第一個月連發
  for (const [id, [y, m]] of Object.entries(sc.wait || {})) s.story.wait[id] = y * 12 + m - 1;
  for (const ev of STORY) {
    if ((ev.y && ev.y[1] < sc.year) || (sc.past || []).includes(ev.id)) { s.story.done[ev.id] = true; s.story.pre[ev.id] = true; }
  }
  s.orders = R.calcOrders(s, player);
  R.log(s, `西元 ${sc.year} 年，${sc.title}。你成為${R.fac(s, player).name}，逐鹿天下的時刻到了。`, 'big');
}
