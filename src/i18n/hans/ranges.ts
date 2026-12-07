// Chinese for the infinity switches under minimum / maximum limits (Counter, Attention, Decision), their setting pins,
// the inspector note, the docs and Gosling's answer about them. Hand-written in both scripts: zh-Hans.ts merges `rangesHans`
// and zh-Hant.ts applies `rangesHant` on top of the generated Traditional dictionary.
const LIMIT_FOREVER_EN = 'Turn on **Maximum is +∞** to count up forever, or **Minimum is −∞** to count down forever. The number above each switch is ignored while it is on.';
const WRAP_NEEDS_EN = 'Wrap around needs both limits. With either one set to infinity, the count stops at the other limit instead.';
const COUNTER_RUNTIME_EN = 'Inc/Dec events are arrivals of a true value, so a pulse train counts once per pulse. The count is exact (0.1 added ten times is 1), and it’s clamped to [min, max] or wraps. Minimum is −∞ and Maximum is +∞ take a limit away: with no maximum the count goes up forever, with no minimum it goes down forever. Wrapping needs both limits, so with one of them at infinity the count stops at the other.';
const GOSLING_EN = 'Minimum and maximum limits have an **infinity switch** right below them: **Minimum is −∞** removes the lower limit and **Maximum is +∞** removes the upper one. The [[n:counter]] has both, [[n:attention]] and [[n:decision]] have a minimum. While a switch is on, the number above it is ignored. Each switch is a normal setting, so it also has a true/false **setting pin**: send true to remove the limit, false to bring it back. Wrap around needs both limits, so with one at infinity the count just stops at the other.';
const PIN_ROW_EN = 'A minimum or maximum comes with a switch right below it (**Minimum is −∞**, **Maximum is +∞**). True removes that limit, so the number is ignored; false brings it back.';
const TIP_EN = 'Switches for infinity, on [[n:counter]], [[n:attention]] and [[n:decision]]';
const TIP_BODY_EN = 'The [[n:counter]] has a switch for both limits, [[n:attention]] and [[n:decision]] for their minimum. Each switch has a setting pin of its own that takes true or false, so a signal can open or close a limit while the program runs.';

export const rangeKeys = { LIMIT_FOREVER_EN, WRAP_NEEDS_EN, COUNTER_RUNTIME_EN, GOSLING_EN, PIN_ROW_EN, TIP_EN, TIP_BODY_EN };

export const rangesHans: Record<string, string> = {
  'Minimum is −∞': '最小值为 −∞',
  'Maximum is +∞': '最大值为 +∞',
  'Minimum salience is −∞': '最小显著度为 −∞',
  'Minimum score is −∞': '最低得分为 −∞',
  'Turn on for no lower limit: the Minimum is ignored and the count can go down forever (−Infinity).': '开启后没有下限：忽略“最小值”，计数可以一直减小（−∞）。',
  'Turn on for no upper limit: the Maximum is ignored and the count can go up forever (+Infinity).': '开启后没有上限：忽略“最大值”，计数可以一直增大（+∞）。',
  'Turn on for no minimum: the strongest candidate is attended however small its weighted salience is (−Infinity).': '开启后没有最小值：无论加权显著度多小，最强的候选都会获得注意（−∞）。',
  'Turn on for no minimum: the best option is chosen whatever its score is (−Infinity).': '开启后没有最小值：无论得分多低，都会选出最佳选项（−∞）。',
  'Not used while “{label}” is on.': '“{label}”开启时不使用。',
  [COUNTER_RUNTIME_EN]: '递增/递减事件是 true 值的到达，所以脉冲序列每个脉冲计一次。计数是精确的（0.1 加十次等于 1），并被限制在 [最小值, 最大值] 内或回绕。“最小值为 −∞”和“最大值为 +∞”会取消一个限值：没有最大值时计数可以一直增大，没有最小值时可以一直减小。回绕需要两个限值，所以其中一个为无穷时，计数会停在另一个限值上。',
  [LIMIT_FOREVER_EN]: '开启“**最大值为 +∞**”可以一直向上计数，开启“**最小值为 −∞**”可以一直向下计数。开关开启时，其上方的数字会被忽略。',
  [WRAP_NEEDS_EN]: '回绕需要两个限值。只要其中一个设为无穷，计数就会停在另一个限值上。',
  'On: no lower limit (−∞). Off: use Minimum.': '开：没有下限（−∞）。关：使用“最小值”。',
  'On: no upper limit (+∞). Off: use Maximum.': '开：没有上限（+∞）。关：使用“最大值”。',
  'Lower limit (default 0). Ignored while Minimum is −∞ is on.': '下限（默认 0）。“最小值为 −∞”开启时被忽略。',
  'With **Minimum salience is −∞** on, Index is −1 only when no input is connected.': '开启“**最小显著度为 −∞**”后，只有在没有连接任何输入时，索引才是 −1。',
  'On: no noise floor. Even the faintest candidate can win.': '开：没有噪声下限，再微弱的候选也可能胜出。',
  'With **Minimum score is −∞** on, the best connected option always wins.': '开启“**最低得分为 −∞**”后，已连接的最佳选项总会胜出。',
  'On: no score floor. The best option is always chosen.': '开：没有得分下限，总会选出最佳选项。',
  [GOSLING_EN]: '最小值和最大值下方都有一个**无穷开关**：“**最小值为 −∞**”取消下限，“**最大值为 +∞**”取消上限。[[n:counter]]两者都有，[[n:attention]]和[[n:decision]]有最小值。开关开启时，上方的数字会被忽略。每个开关都是普通设置，所以也有一个真/假的**设置引脚**：发送 true 取消限值，发送 false 恢复。回绕需要两个限值，所以其中一个为无穷时，计数只会停在另一个限值上。',
  [PIN_ROW_EN]: '最小值或最大值的正下方有一个开关（“**最小值为 −∞**”“**最大值为 +∞**”）。true 取消该限值，其数字被忽略；false 恢复。',
  [TIP_EN]: '无穷开关：[[n:counter]]、[[n:attention]] 和 [[n:decision]]',
  [TIP_BODY_EN]: '[[n:counter]]的两个限值都有开关，[[n:attention]]和[[n:decision]]的最小值有开关。每个开关都有自己的设置引脚，接收 true 或 false，因此信号可以在程序运行时打开或关闭限值。',
};

export const rangesHant: Record<string, string> = {
  'Minimum is −∞': '最小值為 −∞',
  'Maximum is +∞': '最大值為 +∞',
  'Minimum salience is −∞': '最小顯著度為 −∞',
  'Minimum score is −∞': '最低得分為 −∞',
  'Turn on for no lower limit: the Minimum is ignored and the count can go down forever (−Infinity).': '開啟後沒有下限：忽略「最小值」，計數可以一直減小（−∞）。',
  'Turn on for no upper limit: the Maximum is ignored and the count can go up forever (+Infinity).': '開啟後沒有上限：忽略「最大值」，計數可以一直增大（+∞）。',
  'Turn on for no minimum: the strongest candidate is attended however small its weighted salience is (−Infinity).': '開啟後沒有最小值：無論加權顯著度多小，最強的候選都會獲得注意（−∞）。',
  'Turn on for no minimum: the best option is chosen whatever its score is (−Infinity).': '開啟後沒有最小值：無論得分多低，都會選出最佳選項（−∞）。',
  'Not used while “{label}” is on.': '「{label}」開啟時不使用。',
  [COUNTER_RUNTIME_EN]: '遞增/遞減事件是 true 值的到達，所以脈衝序列每個脈衝計一次。計數是精確的（0.1 加十次等於 1），並被限制在 [最小值, 最大值] 內或迴繞。「最小值為 −∞」和「最大值為 +∞」會取消一個限值：沒有最大值時計數可以一直增大，沒有最小值時可以一直減小。迴繞需要兩個限值，所以其中一個為無窮時，計數會停在另一個限值上。',
  [LIMIT_FOREVER_EN]: '開啟「**最大值為 +∞**」可以一直向上計數，開啟「**最小值為 −∞**」可以一直向下計數。開關開啟時，其上方的數字會被忽略。',
  [WRAP_NEEDS_EN]: '迴繞需要兩個限值。只要其中一個設為無窮，計數就會停在另一個限值上。',
  'On: no lower limit (−∞). Off: use Minimum.': '開：沒有下限（−∞）。關：使用「最小值」。',
  'On: no upper limit (+∞). Off: use Maximum.': '開：沒有上限（+∞）。關：使用「最大值」。',
  'Lower limit (default 0). Ignored while Minimum is −∞ is on.': '下限（預設 0）。「最小值為 −∞」開啟時被忽略。',
  'With **Minimum salience is −∞** on, Index is −1 only when no input is connected.': '開啟「**最小顯著度為 −∞**」後，只有在沒有連接任何輸入時，索引才是 −1。',
  'On: no noise floor. Even the faintest candidate can win.': '開：沒有雜訊下限，再微弱的候選也可能勝出。',
  'With **Minimum score is −∞** on, the best connected option always wins.': '開啟「**最低得分為 −∞**」後，已連接的最佳選項總會勝出。',
  'On: no score floor. The best option is always chosen.': '開：沒有得分下限，總會選出最佳選項。',
  [GOSLING_EN]: '最小值和最大值下方都有一個**無窮開關**：「**最小值為 −∞**」取消下限，「**最大值為 +∞**」取消上限。[[n:counter]]兩者都有，[[n:attention]]和[[n:decision]]有最小值。開關開啟時，上方的數字會被忽略。每個開關都是一般設定，所以也有一個真/假的**設定針腳**：傳送 true 取消限值，傳送 false 恢復。迴繞需要兩個限值，所以其中一個為無窮時，計數只會停在另一個限值上。',
  [PIN_ROW_EN]: '最小值或最大值的正下方有一個開關（「**最小值為 −∞**」「**最大值為 +∞**」）。true 取消該限值，其數字被忽略；false 恢復。',
  [TIP_EN]: '無窮開關：[[n:counter]]、[[n:attention]] 和 [[n:decision]]',
  [TIP_BODY_EN]: '[[n:counter]]的兩個限值都有開關，[[n:attention]]和[[n:decision]]的最小值有開關。每個開關都有自己的設定針腳，接收 true 或 false，因此訊號可以在程式執行時開啟或關閉限值。',
};
