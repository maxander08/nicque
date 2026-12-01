// Simplified Chinese for the Combined Quantity module and for the Unit Converter's Combined units.
export const combined: Record<string, string> = {
  'Combined Quantity': '组合量',
  'Combined units': '组合单位',
  'Legacy quantity kind': '旧版量的种类',
  'Legacy From unit': '旧版源单位',
  'Legacy From prefix': '旧版源前缀',
  'Legacy To unit': '旧版目标单位',
  'Legacy To prefix': '旧版目标前缀',
  'face:combined': '组合',
  'Holds a quantity made of several units, such as 9.8 m/s², 5 N·m or 1000 kg/m³, and converts it into any other combination of the same kind.':
    '保存由多个单位构成的量，例如 9.8 m/s²、5 N·m 或 1000 kg/m³，并可把它换算成同类的任何其他组合。',
  'Holds an Amount and a combined unit with as many units as you like. Each unit has an SI prefix, a unit and a power: m with the power 1 and s with the power −2 make m/s², and a negative power divides. Any unit can be combined with any other, with any prefix, in any number. It sends out the quantity as text (<amount><units>), as the amount alone, as the first unit’s SI prefix, as the unit alone and as an SI value. When the Quantity pin carries a signal, the quantity it holds is converted into the units set here, as long as they measure the same thing. Set the first prefix to “auto” and the module picks the step of 1000 that keeps the amount between 1 and 999.':
    '保存一个数值和一个组合单位，组合单位可以包含任意多个单位。每个单位都有 SI 前缀、单位和幂次：幂次为 1 的 m 与幂次为 −2 的 s 组成 m/s²，负幂次表示相除。任何单位都可以与其他任何单位以任何前缀、任意数量组合。它以文本（<数值><单位>）、单独的数值、单独的单位和 SI 值输出该量。“量”引脚有信号时，其中的量会被换算成这里设置的单位，前提是两者度量的是同一种东西。把第一个前缀设为“auto”，模块会选择使数值落在 1 到 999 之间的千倍步长。',
  'A Quantity input whose units measure something else (a mass sent to a speed) gives an error that names both.': '“量”输入的单位度量的是别的东西（把质量送入速度）会报错，并点明两者。',
  'Text that isn’t <amount><units> (for example “m/s5”) gives an error.': '不是“<数值><单位>”形式的文本（例如“m/s5”）会报错。',
  'Combined Quantity (m/s) → another Combined Quantity (km/h): convert between units.': '组合量（m/s）→ 另一个组合量（km/h）：在单位之间换算。',
  'Combined Quantity SI value → Compare or Math: calculate with it whatever units it was written in.': '组合量的 SI 值 → 比较或数学：无论以何种单位书写，都可以拿它来计算。',
  'Combined Quantity Quantity → Projector: display it as <amount><units>.': '组合量的“物理量” → 投影器：以 <数值><单位> 显示。',
  'A quantity to take in: text like 9.8m/s² or 5kN·m, or a plain number (an amount in the units chosen here). It’s converted into the units set on this module and replaces Amount while connected.':
    '要接收的量：如 9.8m/s² 或 5kN·m 的文本，或纯数字（以这里所选单位计的数值）。它会被换算成本模块设置的单位，连接时取代“数值”。',
  'The quantity as text, <amount><units>, for example 9.8m/s². It can feed any Combined Quantity module or the Unit Converter.': '以文本表示的量，<数值><单位>，例如 9.8m/s²。可输入任何组合量模块或单位换算器。',
  'The amount alone, in the units shown on the module.': '单独的数值，以模块上显示的单位计。',
  'The combined unit as written in the quantity: m/s².': '量中所写的组合单位：m/s²。',
  'The same quantity in coherent SI units (m/s² for an acceleration, J for a torque, kg/m³ for a density). Handy for comparing or calculating with quantities written in different units.':
    '同一个量，以一致的 SI 单位表示（加速度为 m/s²，转矩为 J，密度为 kg/m³）。便于比较或计算以不同单位书写的量。',
  'A number, written with the combined unit chosen below.': '一个数字，以下方所选的组合单位书写。',
  'Units': '单位个数',
  'How many units are combined: any number, 1 or more. Each one has its own prefix, unit and power, so m/s is two units (m with the power 1 and s with the power −1) and kg·m/s² is three. Removing a unit removes its settings.':
    '组合了多少个单位：任意数量，1 个或更多。每个单位都有自己的前缀、单位和幂次，所以 m/s 是两个单位（幂次为 1 的 m 和幂次为 −1 的 s），kg·m/s² 是三个。删去一个单位也会删去它的设置。',
  'Unit {n}: prefix': '单位 {n}：前缀',
  'Unit {n}: unit': '单位 {n}：单位',
  'Unit {n}: power': '单位 {n}：幂次',
  'From unit {n}: prefix': '源单位 {n}：前缀',
  'From unit {n}: unit': '源单位 {n}：单位',
  'From unit {n}: power': '源单位 {n}：幂次',
  'To unit {n}: prefix': '目标单位 {n}：前缀',
  'To unit {n}: unit': '目标单位 {n}：单位',
  'To unit {n}: power': '目标单位 {n}：幂次',
  'The SI prefix of this unit, a power of ten placed in front of it: k + m is the kilometre. Units like ft, lb and psi take no prefix, so it’s ignored for them. “auto” (first unit only) picks the step of 1000 that keeps the amount between 1 and 999.':
    '该单位的 SI 前缀，即放在单位前面的 10 的幂：k + m 是千米。ft、lb、psi 等单位不带前缀，对它们会被忽略。“auto”（仅第一个单位）会选择使数值落在 1 到 999 之间的千倍步长。',
  'Any unit: metres, seconds, newtons, litres, miles … Units that already hold a power or a division (m², km/h) are made by combining the plain ones.':
    '任何单位：米、秒、牛顿、升、英里……已经含有乘方或除法的单位（m²、km/h）由基本单位组合而成。',
  'A whole number: 1 multiplies by the unit, 2 squares it, 3 cubes it, and a negative number divides: −1 is “per”, −2 is “per squared”. 0 leaves the unit out.':
    '整数：1 表示乘以该单位，2 表示平方，3 表示立方，负数表示相除：−1 是“每”，−2 是“每平方”。0 表示不使用该单位。',
  'From units': '源单位个数',
  'To units': '目标单位个数',
  'How many units the “From” unit is made of: any number, 1 or more. Each one has its own prefix, unit and power, so m/s is two units and kg·m/s² is three.':
    '“源单位”由多少个单位构成：任意数量，1 个或更多。每个单位都有自己的前缀、单位和幂次，所以 m/s 是两个单位，kg·m/s² 是三个。',
  'How many units the “To” unit is made of: any number, 1 or more. Each one has its own prefix, unit and power.':
    '“目标单位”由多少个单位构成：任意数量，1 个或更多。每个单位都有自己的前缀、单位和幂次。',
  // messages the modules show while the program runs
  '{a} doesn’t measure the same thing as {b}, the combined unit of this module ({c} in SI). Change its units, or send a quantity that fits.':
    '{a} 与本模块的组合单位 {b}（SI 单位为 {c}）度量的不是同一种东西。请更改本模块的单位，或送入相符的量。',
  'The Quantity pin needs text like 9.8m/s² or a number.': '“量”引脚需要如 9.8m/s² 的文本或数字。',
  'The Quantity pin needs text like 120km/h or a number.': '“量”引脚需要如 120km/h 的文本或数字。',
  '“{q}” isn’t a quantity. Write an amount followed by a unit, like 9.8m/s².': '“{q}”不是一个量。请写出数值，后面跟单位，例如 9.8m/s²。',
  '{a} ({x} in SI) and {b} ({y} in SI) don’t measure the same thing, so one can’t be converted into the other. Change the units so that both measure the same.':
    '{a}（SI 单位为 {x}）与 {b}（SI 单位为 {y}）度量的不是同一种东西，所以无法互相换算。请更改单位，使两者度量同一种东西。',
  '“{run}” isn’t a known unit.': '“{run}”不是已知的单位。',
  'The unit is empty.': '单位为空。',
  'A bracket in the unit isn’t closed.': '单位中有括号没有闭合。',
  'A bracket in the unit isn’t opened.': '单位中有括号没有对应的左括号。',
  'A unit is missing next to a “·” or “/”.': '“·”或“/”旁边缺少单位。',
  'That isn’t a unit.': '这不是一个单位。',
  // documentation
  'You want a quantity made of several units, like a speed in km/h, an acceleration in m/s², a torque in N·m, a density in kg/m³ or a viscosity in Pa·s, or want to convert it into another combination of the same kind.':
    '你想要一个由多个单位构成的量，例如以 km/h 表示的速度、以 m/s² 表示的加速度、以 N·m 表示的转矩、以 kg/m³ 表示的密度或以 Pa·s 表示的粘度，或想把它换算成同类的另一种组合。',
  'Add **Combined Quantity** and type an **Amount**. **Units** says how many units are combined: it starts with two, m and s, which make m/s.':
    '添加**组合量**并输入**数值**。**单位个数**表示组合了多少个单位：初始为两个，m 和 s，合起来是 m/s。',
  'For each unit pick its **Prefix**, its **Unit** and its **Power**. A power of 1 multiplies, 2 squares, and a negative power divides: m with 1 and s with −2 make m/s².':
    '为每个单位选择它的**前缀**、**单位**和**幂次**。幂次 1 表示相乘，2 表示平方，负幂次表示相除：幂次为 1 的 m 和幂次为 −2 的 s 组成 m/s²。',
  'Connect **Quantity** (text such as 9.8m/s²) to a [[n:projector]] or [[n:text]] module to read it, or **Amount** to anything that takes a number.':
    '把**物理量**（如 9.8m/s² 的文本）接到 [[n:projector]] 或 [[n:text]] 模块来读取，或把**数值**接到任何接收数字的模块。',
  'To convert, wire **Quantity** into the **Quantity** input of another Combined Quantity, or of a [[n:actor-unitconv]] set to Combined units, and set its units to what you want to read.':
    '要换算，请把**物理量**接到另一个组合量，或设为“组合单位”的 [[n:actor-unitconv]] 的**物理量**输入，再把它的单位设成你想读取的单位。',
  'There is no limit on the units: raise **Units** to add more, lower it to remove the last ones. kg·m/s² is three units, and so is mol/(L·s).':
    '单位的个数没有上限：增大**单位个数**可添加，减小则删去最后几个。kg·m/s² 是三个单位，mol/(L·s) 也是三个。',
  'Any unit with any SI prefix can be one of them: *k* + *m*, *m* + *s* … The units on offer are every unit of the Quantities section and the everyday ones of the Unit Converter: feet, miles, pounds, psi, gallons and more.':
    '任何单位加上任何 SI 前缀都可以是其中之一：*k* + *m*、*m* + *s* ……可选的单位包括“量”部分的所有单位，以及单位换算器里常用的日常单位：英尺、英里、磅、psi、加仑等。',
  'Text on the Quantity input is read the way you would write it: 9.8 m/s², 5kN·m, 120 km/h, 1/s, kg*m/s^2, mol/(L·s). Use · or a space to multiply, / to divide, ^ or a superscript for a power, and brackets to group. A / divides the one unit after it.':
    '“物理量”输入的文本按你平时的写法读取：9.8 m/s²、5kN·m、120 km/h、1/s、kg*m/s^2、mol/(L·s)。用 · 或空格表示相乘，/ 表示相除，^ 或上标表示幂，括号用于分组。/ 只除以它后面的那一个单位。',
  'Set the first **Prefix** to *auto* and the module picks the step of 1000 that keeps the amount between 1 and 999.':
    '把第一个**前缀**设为 *auto*，模块会选择使数值落在 1 到 999 之间的千倍步长。',
  'A temperature scale on its own keeps its offset (25 °C is 298.15 K). Inside a combination it is a difference of temperature, so J/(kg·°C) is the same as J/(kg·K).':
    '单独使用的温标会保留其零点偏移（25 °C 是 298.15 K）。在组合中它表示温度差，所以 J/(kg·°C) 与 J/(kg·K) 相同。',
  'Every setting is also a pin on the left edge, in the order of the settings, so a signal can change a unit while the program runs.':
    '每个设置在左边缘也有对应引脚，按设置的顺序排列，因此运行中可以用信号更改单位。',
  'Two combined units convert into each other only when they measure the same thing: m/s and km/h do, m/s and m/s² don’t. The module names both when they don’t fit.':
    '两个组合单位只有在度量同一种东西时才能互相换算：m/s 和 km/h 可以，m/s 和 m/s² 不行。不相符时模块会点明两者。',
  'Units written without a separator are read with as few units as possible: *ms* is a millisecond, not a metre-second (write m·s for that), and *mm* is a millimetre.':
    '不带分隔符连写的单位会按尽可能少的单位来读：*ms* 是毫秒，而不是米秒（米秒请写 m·s），*mm* 是毫米。',
  'Powers are whole numbers, and the amount is held to 12 significant digits.': '幂次是整数，数值保留 12 位有效数字。',
  'Speed, Acceleration, Viscosity, Magnetic field strength and Exposure are not modules of their own any more: they are combined units. Programs saved with them open as a Combined Quantity.':
    '速度、加速度、粘度、磁场强度和照射量不再是单独的模块：它们都是组合单位。保存有这些模块的程序会作为组合量打开。',
  'How much, in the combined unit below. Negative amounts are fine.': '数值，以下方的组合单位计。负数也可以。',
  'How many units are combined. Any number, 1 or more.': '组合了多少个单位。任意数量，1 个或更多。',
  'Combined units can only be converted into a combination that measures the same thing: km/h into m/s, N·m into J, kg/m³ into g/cm³. Anything else gives an error that names both.':
    '组合单位只能换算成度量同一种东西的组合：km/h 换 m/s、N·m 换 J、kg/m³ 换 g/cm³。其他情况会报错并点明两者。',
  'For anything made of several units (km/h, m/s², N·m, kg/m³) choose **Combined units**. **From units** and **To units** say how many units each side has, and every unit has its own prefix, unit and power. Any number of units is fine.':
    '凡是由多个单位构成的量（km/h、m/s²、N·m、kg/m³），请选**组合单位**。**源单位个数**和**目标单位个数**表示两边各有多少个单位，每个单位都有自己的前缀、单位和幂次。单位个数不限。',
  'Combined units only: how many units the From unit is made of.': '仅用于组合单位：源单位由多少个单位构成。',
  'Combined units only: how many units the To unit is made of.': '仅用于组合单位：目标单位由多少个单位构成。',
};
