// Strings of the 2D Graph and 3D Graph nodes, the NES quantity outputs and the Equation's y(x) NES output (Simplified, then Traditional).
import { graphModesHans, graphModesHant } from './graphmodes';
const graphsHansBase: Record<string, string> = {
  '2D Graph': '二维图', '3D Graph': '三维图', 'Own window': '自定义窗口',
  'Quantity (NES)': '数量（NES）', 'y(x) (NES)': 'y(x)（NES）',
  'The Equation input needs an NES object from an Equation node or a Calculus Engine.': '“方程”输入需要来自方程节点或微积分引擎的 NES 对象。',
  'A matrix or a vector is not a curve. Show it with a Projector.': '矩阵或向量不是曲线，请用投影仪显示。',
  'A matrix or a vector is not a surface. Show it with a Projector.': '矩阵或向量不是曲面，请用投影仪显示。',
  'y max must be greater than y min.': 'y 最大值必须大于 y 最小值。',
  'Enter a surface z = ƒ(x, y), for example sin(x) * cos(y).': '请输入曲面 z = ƒ(x, y)，例如 sin(x) * cos(y)。',
  'Equations are drawn by the 2D Graph and 3D Graph nodes. Connect a numeric signal or a file here.': '方程由二维图和三维图节点绘制。请在此连接数值信号或文件。',
};
const graphsHantBase: Record<string, string> = {
  '2D Graph': '二維圖', '3D Graph': '三維圖', 'Own window': '自訂視窗',
  'Quantity (NES)': '數量（NES）', 'y(x) (NES)': 'y(x)（NES）',
  'The Equation input needs an NES object from an Equation node or a Calculus Engine.': '「方程」輸入需要來自方程節點或微積分引擎的 NES 物件。',
  'A matrix or a vector is not a curve. Show it with a Projector.': '矩陣或向量不是曲線，請用投影儀顯示。',
  'A matrix or a vector is not a surface. Show it with a Projector.': '矩陣或向量不是曲面，請用投影儀顯示。',
  'y max must be greater than y min.': 'y 最大值必須大於 y 最小值。',
  'Enter a surface z = ƒ(x, y), for example sin(x) * cos(y).': '請輸入曲面 z = ƒ(x, y)，例如 sin(x) * cos(y)。',
  'Equations are drawn by the 2D Graph and 3D Graph nodes. Connect a numeric signal or a file here.': '方程由二維圖和三維圖節點繪製。請在此連接數值訊號或檔案。',
};

export const graphsHans: Record<string, string> = { ...graphsHansBase, ...graphModesHans };
export const graphsHant: Record<string, string> = { ...graphsHantBase, ...graphModesHant };
