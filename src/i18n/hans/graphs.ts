// Strings of the 2D Graph and 3D Graph nodes, the NES quantity outputs and the Equation's y(x) NES output (Simplified, then Traditional).
import { graphModesHans, graphModesHant } from './graphmodes';
const graphsHansBase: Record<string, string> = {
  '2D Graph': '二维图', '3D Graph': '三维图', 'Own window': '自定义窗口',
  'Quantity (NES)': '数量（NES）', 'y(x) (NES)': 'y(x)（NES）', '{y} (NES)': '{y}（NES）',
  'The Equation input needs an NES object from an Equation node or a Calculus Engine.': '“方程”输入需要来自方程节点或微积分引擎的 NES 对象。',
  'A matrix or a vector is not a curve. Show it with a Display.': '矩阵或向量不是曲线，请用显示器显示。',
  'A matrix or a vector is not a surface. Show it with a Display.': '矩阵或向量不是曲面，请用显示器显示。',
  'y max must be greater than y min.': 'y 最大值必须大于 y 最小值。',
  'Enter a surface z = ƒ(x, y), for example sin(x) * cos(y).': '请输入曲面 z = ƒ(x, y)，例如 sin(x) * cos(y)。',
  'Equations are drawn by the 2D Graph and 3D Graph nodes. Connect a numeric signal or a file here.': '方程由二维图和三维图节点绘制。请在此连接数值信号或文件。',
  "Write the multiplication: “{a} * {b}”. Names that touch are one name (ax is one variable, not a·x), and only a number may stand directly in front of a name, function or bracket (2x, 3sin(x)).": "请写出乘号：“{a} * {b}”。相连的名称是同一个名称（ax 是一个变量，不是 a·x），只有数字可以直接写在名称、函数或括号前面（2x、3sin(x)）。",
  "“{a}” is not a function I know. Functions: {b}. To multiply a variable by a bracket, write the * (for example a * (x + 1)).": "“{a}”不是已知的函数。可用函数：{b}。变量与括号相乘时请写出 *（例如 a * (x + 1)）。",
  "“{a}” has no value yet, so it stays a symbol. Give it a value with a Variables node, a variable reference or a parameter.": "“{a}”还没有值，所以它仍是一个符号。请用变量节点、变量引用或参数给它赋值。",
  "{a} have no value yet, so they stay symbols. Give them values with a Variables node, variable references or parameters.": "{a}还没有值，所以它们仍是符号。请用变量节点、变量引用或参数给它们赋值。",
  "Write multiplication between names: `a*x`, not `a x`. A name is read whole, so `ax` is one variable called ax; any name you choose (y, velocity, theta) is a variable. Only a number may stand directly in front of a name, function or bracket (`2x`, `3sin(x)`).": "名称之间的乘法要写出来：`a*x`，不是 `a x`。名称按整体读取，所以 `ax` 是名为 ax 的一个变量；你取的任何名称（y、velocity、theta）都是变量。只有数字可以直接写在名称、函数或括号前面（`2x`、`3sin(x)`）。",
};
const graphsHantBase: Record<string, string> = {
  '2D Graph': '二維圖', '3D Graph': '三維圖', 'Own window': '自訂視窗',
  'Quantity (NES)': '數量（NES）', 'y(x) (NES)': 'y(x)（NES）', '{y} (NES)': '{y}（NES）',
  'The Equation input needs an NES object from an Equation node or a Calculus Engine.': '「方程」輸入需要來自方程節點或微積分引擎的 NES 物件。',
  'A matrix or a vector is not a curve. Show it with a Display.': '矩陣或向量不是曲線，請用投影儀顯示。',
  'A matrix or a vector is not a surface. Show it with a Display.': '矩陣或向量不是曲面，請用投影儀顯示。',
  'y max must be greater than y min.': 'y 最大值必須大於 y 最小值。',
  'Enter a surface z = ƒ(x, y), for example sin(x) * cos(y).': '請輸入曲面 z = ƒ(x, y)，例如 sin(x) * cos(y)。',
  'Equations are drawn by the 2D Graph and 3D Graph nodes. Connect a numeric signal or a file here.': '方程由二維圖和三維圖節點繪製。請在此連接數值訊號或檔案。',
  "Write the multiplication: “{a} * {b}”. Names that touch are one name (ax is one variable, not a·x), and only a number may stand directly in front of a name, function or bracket (2x, 3sin(x)).": "請寫出乘號：“{a} * {b}”。相連的名稱是同一個名稱（ax 是一個變數，不是 a·x），只有數字可以直接寫在名稱、函式或括號前面（2x、3sin(x)）。",
  "“{a}” is not a function I know. Functions: {b}. To multiply a variable by a bracket, write the * (for example a * (x + 1)).": "“{a}”不是已知的函式。可用函式：{b}。變數與括號相乘時請寫出 *（例如 a * (x + 1)）。",
  "“{a}” has no value yet, so it stays a symbol. Give it a value with a Variables node, a variable reference or a parameter.": "“{a}”還沒有值，所以它仍是一個符號。請用變數節點、變數引用或參數給它賦值。",
  "{a} have no value yet, so they stay symbols. Give them values with a Variables node, variable references or parameters.": "{a}還沒有值，所以它們仍是符號。請用變數節點、變數引用或參數給它們賦值。",
  "Write multiplication between names: `a*x`, not `a x`. A name is read whole, so `ax` is one variable called ax; any name you choose (y, velocity, theta) is a variable. Only a number may stand directly in front of a name, function or bracket (`2x`, `3sin(x)`).": "名稱之間的乘法要寫出來：`a*x`，不是 `a x`。名稱按整體讀取，所以 `ax` 是名為 ax 的一個變數；你取的任何名稱（y、velocity、theta）都是變數。只有數字可以直接寫在名稱、函式或括號前面（`2x`、`3sin(x)`）。",
};

export const graphsHans: Record<string, string> = { ...graphsHansBase, ...graphModesHans };
export const graphsHant: Record<string, string> = { ...graphsHantBase, ...graphModesHant };
