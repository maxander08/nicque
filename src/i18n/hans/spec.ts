// Simplified Chinese for: the Logic Gates section, the Exponent and Modulo nodes, the Prefix output of the Quantities, and in the Logic section
// the nested Variables / If / While / For, condition expressions and global variables.
// Traditional Chinese is generated from this dictionary by scripts/i18n/gen-hant.ts.

/** Labels of the settings of a nested loop: “Nested loop 1.2: Count from”. */
const loopLabels: [string, string][] = [
  ['Loop', '循环'], ['Conditions must be', '条件需要'], ['Conditions', '条件'], ['Always go round once', '至少执行一圈'], ['Most loops', '最多圈数'],
  ['Loops inside', '内部循环'], ['Count from', '起始值'], ['Count to', '终止值'], ['Step', '步长'],
];
const nestedLoop: Record<string, string> = {};
for (const [en, zh] of loopLabels) nestedLoop[`Nested loop {n}: ${en}`] = `嵌套循环 {n}：${zh}`;
for (const [en, zh] of [['left value', '左值'], ['relation', '关系'], ['right value', '右值'], ['condition', '条件']]) nestedLoop[`Nested loop {n} · Condition {k}: ${en}`] = `嵌套循环 {n} · 条件 {k}：${zh}`;

export const spec: Record<string, string> = {
  ...nestedLoop,
  // Logic Gates
  'Logic Gates': '逻辑门',
  'Logic gates': '逻辑门',
  'NOT Gate': '非门', 'OR Gate': '或门', 'NOR Gate': '或非门', 'XOR Gate': '异或门', 'XNOR Gate': '同或门', 'AND Gate': '与门', 'NAND Gate': '与非门',
  'face:and': '与', 'face:or': '或', 'face:not': '非', 'face:nand': '与非', 'face:nor': '或非', 'face:xor': '异或', 'face:xnor': '同或', 'face:equ': '方程',
  'Flips a true / false value: true becomes false, and false becomes true.': '翻转真 / 假值：真变为假，假变为真。',
  'True when at least one of its inputs is true.': '至少有一个输入为真时输出真。',
  'True only when none of its inputs is true.': '只有所有输入都不为真时才输出真。',
  'True when exactly one of its two inputs is true.': '两个输入中恰好有一个为真时输出真。',
  'True when its two inputs are the same.': '两个输入相同时输出真。',
  'True only when both of its inputs are true.': '只有两个输入都为真时才输出真。',
  'False only when both of its inputs are true.': '只有两个输入都为真时才输出假。',
  'out = NOT A. A is true when it is true or any number other than 0. The output is true while A is false, and false while A is true.': '输出 = 非 A。A 为 true 或任何不为 0 的数字时视为真。A 为假时输出真，A 为真时输出假。',
  'out = A OR B. The output is false only when both A and B are false. A missing B counts as false, so the gate then passes A on.': '输出 = A 或 B。只有 A 和 B 都为假时输出才为假。未连接的 B 视为假，此时门会原样传递 A。',
  'out = NOT (A OR B). The output is true only when both A and B are false. A missing B counts as false, so the gate then acts as NOT A.': '输出 = 非（A 或 B）。只有 A 和 B 都为假时输出才为真。未连接的 B 视为假，此时门的作用相当于非 A。',
  'out = A XOR B. The output is true when A and B differ, and false when they are the same. A missing B counts as false, so the gate then passes A on.': '输出 = A 异或 B。A 和 B 不同时输出真，相同时输出假。未连接的 B 视为假，此时门会原样传递 A。',
  'out = NOT (A XOR B). The output is true when A and B are both true or both false. A missing B counts as false, so the gate then acts as NOT A.': '输出 = 非（A 异或 B）。A 和 B 同为真或同为假时输出真。未连接的 B 视为假，此时门的作用相当于非 A。',
  'out = A AND B. The output is true only when A and B are both true. A missing B counts as true, so the gate then passes A on.': '输出 = A 与 B。只有 A 和 B 都为真时输出才为真。未连接的 B 视为真，此时门会原样传递 A。',
  'out = NOT (A AND B). The output is false only when A and B are both true. A missing B counts as true, so the gate then acts as NOT A.': '输出 = 非（A 与 B）。只有 A 和 B 都为真时输出才为假。未连接的 B 视为真，此时门的作用相当于非 A。',
  'First input. A boolean, or a number: 0 is false and any other number is true.': '第一个输入。可以是布尔值或数字：0 为假，其他数字为真。',
  'Second input, in the same way. When nothing is connected to it, it counts as the value that leaves the gate answering for A alone.': '第二个输入，规则相同。未连接时，它取让门仅由 A 决定结果的那个值。',
  'The result of the gate, as a boolean. Into a number input it arrives as 1 (true) or 0 (false).': '门的结果，为布尔值。接入数字输入时会变成 1（真）或 0（假）。',
  // Exponent and Modulo
  'Raises a number to a power.': '把一个数求幂。',
  'out = a ^ b, or a ^ exponent when nothing is connected to b. Any numbers work: whole, negative or decimal bases and exponents. Whole-number exponents are exact, including negative ones (2 to the power −2 = 0.25), and so are exponents of 1, 0 and −1. A fractional exponent (9 ^ 0.5, 2 ^ 1.5) never ends and never repeats, so it is worked out to the Precision setting (50 significant digits by default). Anything to the power 0 is 1.': '输出 = a ^ b；b 未连接时为 a ^ 指数。任何数字都可以：整数、负数或小数的底数和指数。整数指数的结果是精确的，包括负指数（2 的 −2 次方 = 0.25），底数为 1、0 和 −1 时也是如此。小数指数（9 ^ 0.5、2 ^ 1.5）的结果既不会终止也不会循环，因此按“精度”设置计算（默认 50 位有效数字）。任何数的 0 次方都是 1。',
  'Zero raised to a negative power gives an error and sends out nothing.': '零的负数次方会报错，且不输出任何内容。',
  'A negative base with a fractional exponent gives an error, since the answer isn’t a real number.': '负数底数配小数指数会报错，因为结果不是实数。',
  'Base: the number to raise.': '底数：要求幂的数。',
  'Exponent; replaces the exponent setting when connected.': '指数；连接后会取代“指数”设置。',
  'a ^ (b or exponent).': 'a ^（b 或指数）。',
  'Modulo': '取模',
  'Takes the remainder of a division.': '求除法的余数。',
  'out = a % b, or a % modulus when nothing is connected to b. The remainder is exact and works for decimals too (5.5 % 2 = 1.5). It has the sign of b, like the mod function of the Math node: −1 % 3 = 2.': '输出 = a % b；b 未连接时为 a % 模数。余数是精确的，小数也适用（5.5 % 2 = 1.5）。余数的符号与 b 相同，和“数学”模块的 mod 函数一致：−1 % 3 = 2。',
  'A modulus of 0 gives an error and sends out nothing.': '模数为 0 会报错，且不输出任何内容。',
  'Dividend: the value to take the remainder of.': '被除数：要取余数的值。',
  'Replaces the modulus when connected.': '连接后会取代“模数”设置。',
  'Remainder': '余数',
  'a % (b or modulus).': 'a %（b 或模数）。',
  'Modulus': '模数',
  // Quantities
  'The SI prefix of the amount, as its symbol (k, m, μ …). It is empty when there is no prefix, and it is the prefix that “auto” picked when Prefix is set to auto.': '数值的 SI 前缀，以符号表示（k、m、μ …）。没有前缀时为空；前缀设为“自动”时，则是自动选定的前缀。',
  // Global variables
  'The name of the variable. It labels the variable’s pins and its row on the module. It’s only a name, so two variables may even share one. Every variable is global: type its name in any setting, in any module, to use its value there.': '变量的名称。它会标注变量的引脚和模块上的对应行。这只是个名称，两个变量甚至可以同名。每个变量都是全局的：在任何模块的任何设置中输入它的名称，就能在那里使用它的值。',
  'Uses a variable: its value is used while the program runs.': '使用了变量：程序运行时会使用它的值。',
  'variable': '变量',
  'Type of variable {n}': '变量 {n} 的类型',
  'Variables inside variable {n}': '变量 {n} 内的变量',
  'How many variables sit inside this one (0 for none). Each gets its own pins and settings, and is used by its full name, like player.score.': '这个变量内部有多少个变量（0 表示没有）。每个都有自己的引脚和设置，并以全名使用，例如 player.score。',
  // Nested If / Else, expressions
  'Expression (x == 5 && y == 10)': '表达式（x == 5 && y == 10）',
  'A condition written like an equation, for example x == 5 && y == 10. It can use the name of any variable defined in any module, the two pins of this test as left and right, numbers, text in quotes, true and false. Compare with == != < > <= >=, combine with && (and) || (or) ! (not), xor, nand, nor and xnor, calculate with + − * / % ^, and call abs(), min(), max(), contains(), len() and more.': '像写方程一样写成的条件，例如 x == 5 && y == 10。可以使用任何模块中定义的任何变量名、此测试的两个引脚（left 和 right）、数字、引号中的文本，以及 true 和 false。用 == != < > <= >= 比较，用 &&（与）、||（或）、!（非）、xor、nand、nor 和 xnor 组合，用 + − * / % ^ 计算，还可以调用 abs()、min()、max()、contains()、len() 等函数。',
  'Branch {n}: condition': '分支 {n}：条件',
  'Condition {n}: condition': '条件 {n}：条件',
  'Branches inside branch {n}': '分支 {n} 内的分支',
  'How many branches sit inside this one (0 for none). They are only tried while this branch’s test holds, so this is an If / Else inside an If / Else, to any depth. Each gets its own test, pins and output, and the branch gets an Else output of its own.': '这个分支内部有多少个分支（0 表示没有）。只有在此分支的测试成立时才会尝试它们，因此这就是“如果 / 否则”里面的“如果 / 否则”，可嵌套到任意深度。每个分支都有自己的测试、引脚和输出，而这个分支也会获得自己的“否则”输出。',
  '{name} · Else': '{name} · 否则',
  'Gets the value while this branch’s test holds but none of the branches inside it does. It’s empty otherwise.': '此分支的测试成立、但其内部没有任何分支的测试成立时获得该值。其余情况为空。',
  // Nested loops
  'Nested loop {n}': '嵌套循环 {n}',
  'Nested loop {n} · Condition {k}': '嵌套循环 {n} · 条件 {k}',
  '{name} · Each loop': '{name} · 每圈',
  '{name} · Loop number': '{name} · 圈数',
  '{name} · Done': '{name} · 完成',
  'Loops inside': '内部循环',
  'How many loops run inside this one (0 for none). Every time this loop goes round, each loop inside it runs through all of its own rounds first, then this loop goes on to its next round: a loop inside a loop, to any depth. Each nested loop has its own settings and its own Each loop, Loop number and Done outputs.': '这个循环内部运行多少个循环（0 表示没有）。这个循环每执行一圈，它内部的每个循环都会先完整执行自己的所有圈，然后这个循环才进入下一圈：循环里的循环，可嵌套到任意深度。每个嵌套循环都有自己的设置，以及自己的“每圈”“圈数”和“完成”输出。',
};
