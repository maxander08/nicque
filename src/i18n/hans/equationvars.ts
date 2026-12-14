// The Equation node's variables (one setting pin per variable, y(a,b) output) in Simplified and Traditional Chinese. Merged into zh-Hans.ts and
// zh-Hant.ts only for keys that are not there yet, so no existing wording of the app changes. One entry per line: [English, 简体, 繁體].
const T: [string, string, string][] = [
  ['The x where y is worked out: a number, a fraction, an exact decimal or a calculation with numbers (3/4, 0.1, 2pi), or an NES object on the setting pin. The graph still runs along x.', '计算 y 时所用的 x：数字、分数、精确小数或由数字组成的算式（3/4、0.1、2pi），或设置引脚上的 NES 对象。图像仍沿 x 绘制。', '計算 y 時所用的 x：數字、分數、精確小數或由數字組成的算式（3/4、0.1、2pi），或設定接腳上的 NES 物件。圖形仍沿 x 繪製。'],
  ['The value of {name}: a number, a fraction, an exact decimal or a calculation with numbers (3/4, 0.1, 2pi), or an NES object on the setting pin. It is used for y and for the graph. Empty keeps {name} as a symbol.', '{name} 的值：数字、分数、精确小数或由数字组成的算式（3/4、0.1、2pi），或设置引脚上的 NES 对象。它用于 y 和图像。留空则 {name} 保持为符号。', '{name} 的值：數字、分數、精確小數或由數字組成的算式（3/4、0.1、2pi），或設定接腳上的 NES 物件。它用於 y 和圖形。留空則 {name} 保持為符號。'],
  ['The value kept for {name}, which is not in the equation now. It is not used; it comes back if {name} is written again.', '为 {name} 保留的值，它现在不在方程中，不会被使用；再次写出 {name} 时会恢复。', '為 {name} 保留的值，它現在不在方程中，不會被使用；再次寫出 {name} 時會恢復。'],
  ['The value of the first equation for the values of its variables (the setting pins named after them). The pin is named after the variables: y(x), y(a,b) …', '第一个方程在其变量取值（以变量命名的设置引脚）下的值。引脚以变量命名：y(x)、y(a,b) ……', '第一個方程在其變數取值（以變數命名的設定接腳）下的值。接腳以變數命名：y(x)、y(a,b) ……'],
  ['The value of the first equation for the values of its variables as an NES object: the number itself, every digit kept, set as mathematics. It is a value, not the function: use the Equation output for the function. It can feed any pin that takes NES (an Equation, a Quantities module, a Display).', '第一个方程在其变量取值下的值，以 NES 对象表示：就是这个数本身，保留每一位数字，按数学格式排版。它是一个值，不是函数：函数请用方程输出。可接入任何接受 NES 的引脚（方程、数量模块、显示器）。', '第一個方程在其變數取值下的值，以 NES 物件表示：就是這個數本身，保留每一位數字，按數學格式排版。它是一個值，不是函數：函數請用方程輸出。可接入任何接受 NES 的接腳（方程、數量模組、顯示器）。'],
  ['Stores one or more equations as data. Route its Equation output to a Meter to draw the graph. Every variable of the equation has a setting pin of its own, and y(…) is the value of the first equation for them.', '把一个或多个方程存为数据。把它的方程输出接到仪表即可绘制图像。方程的每个变量都有自己的设置引脚，y(…) 是第一个方程在这些取值下的值。', '把一個或多個方程存為資料。把它的方程輸出接到儀表即可繪製圖形。方程的每個變數都有自己的設定接腳，y(…) 是第一個方程在這些取值下的值。'],
  ['A value on a variable’s pin that is not a single number (a matrix, a vector, text) gives an error that names the variable.', '变量引脚上的值如果不是单个数字（矩阵、向量、文本），会给出指明该变量的错误。', '變數接腳上的值如果不是單一數字（矩陣、向量、文字），會給出指明該變數的錯誤。'],
  ['y not being a finite number (for example sqrt of a negative) gives a warning and clears the y output; the graph shows a gap there.', 'y 不是有限数（例如负数的平方根）会给出警告并清空 y 输出；图像在该处显示为断开。', 'y 不是有限數（例如負數的平方根）會給出警告並清空 y 輸出；圖形在該處顯示為斷開。'],
  ['a*x + b (pins a, x and b; y(a,x,b))', 'a*x + b（引脚 a、x 和 b；y(a,x,b)）', 'a*x + b（接腳 a、x 和 b；y(a,x,b)）'],
  ['a^2 + b^2 (pins a and b; y(a,b))', 'a^2 + b^2（引脚 a 和 b；y(a,b)）', 'a^2 + b^2（接腳 a 和 b；y(a,b)）'],
  ['The value of “{name}” {reason}', '“{name}”的值{reason}', '「{name}」的值{reason}'],
];
export const equationVarsHans: Record<string, string> = Object.fromEntries(T.map(([en, s]) => [en, s]));
export const equationVarsHant: Record<string, string> = Object.fromEntries(T.map(([en, , t]) => [en, t]));
