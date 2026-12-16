// Simplified Chinese for NMS (the Nicque Mapping System): the Map and Globe modes, labels and the text of their documentation.
// Traditional Chinese is generated from this dictionary by scripts/i18n/gen-hant.ts.
export const nms: Record<string, string> = {
  // Map
  'Reads a place from the Place pin (or the Default place setting) and shows it on an NMS map (Nicque Mapping System), with a pin on the spot. NMS is the program’s own mapping system: it takes its data from OpenStreetMap and draws the map itself, in the program’s style, with names in the interface language and, under them, in the language of the place. It has four modes: Street, Night, Satellite (Copernicus Sentinel-2) and Terrain. It understands cities, countries, provinces, districts, streets, lanes, addresses and landmarks anywhere on Earth, in English, Simplified or Traditional Chinese: 台北市忠孝東路, 台北市忠孝东路 and Zhongxiao E Rd, Taipei are the same road. A road is highlighted in orange along its whole length; add a section (Sec 3, 三段) or a lane (181巷) and only that part is. Coordinates like 35.68, 139.76 work too. Cities and countries the program knows show up right away. Everything else is looked up in OpenStreetMap data, which also gives the outline of an area. The node shows the map. The expand button opens a window where you can drag and zoom all the way down to single buildings. The latitude, longitude and name come out on the right. Map data and imagery need an internet connection, and they’re the only network use in this module.':
    '从“地点”引脚（或“默认地点”设置）读取地点，并在 NMS 地图（Nicque 地图系统）上用图钉标出确切位置。NMS 是程序自己的地图系统：数据来自 OpenStreetMap，地图由程序自己按程序的风格绘制，名称使用界面语言，其下方再写出当地语言的名称。它有四种模式：街道、夜间、卫星（哥白尼 Sentinel-2）和地形。可以识别地球上任何地方的城市、国家、省份、区县、街道、巷弄、地址和地标，支持英文、简体中文和繁体中文：台北市忠孝東路、台北市忠孝东路和 Zhongxiao E Rd, Taipei 是同一条路。道路会沿整条路以橙色高亮；加上路段（Sec 3、三段）或巷弄（181巷）后，只高亮那一部分。也可以直接输入 35.68, 139.76 这样的坐标。程序已知的城市和国家会立即显示，其他内容则在 OpenStreetMap 数据中查找，同时取回区域的轮廓。节点上显示地图；点击展开按钮会打开一个窗口，可在其中拖动并放大到单栋建筑。纬度、经度和名称从右侧输出。地图数据和影像需要联网，这是本模块唯一的网络用途。',
  'Text “台北市忠孝東路三段” → Map: only section 3 of the road is highlighted.': '文本“台北市忠孝東路三段”→ 地图：只高亮这条路的第三段。',
  'Dark matches the rest of the program. Light is a light street map. Only Street mode uses it.': '深色与程序其他部分一致；浅色是浅色街道地图。只有“街道”模式使用该设置。',
  'Map mode': '地图模式',
  'Street is the program’s own black map. Night is a dark blue night map. Satellite is Copernicus Sentinel-2 imagery. Terrain is relief: elevation and hill shade, with water.': '“街道”是程序自己的黑色地图；“夜间”是深蓝色的夜间地图；“卫星”是哥白尼 Sentinel-2 影像；“地形”是地势图：高程与山体阴影，并带有水系。',
  'Show labels': '显示标注',
  'Writes the names of places, streets, water and natural features on the map, in the interface language and, under them, in the language of the place. Off shows the picture alone.': '在地图上写出地点、街道、水体和自然地物的名称，使用界面语言，其下方再写出当地语言的名称。关闭时只显示画面。',
  'Street': '街道', 'Night': '夜间', 'Satellite': '卫星', 'Terrain': '地形',
  // Globe
  'Reads a place from the Place pin (or the Default place setting), turns the globe to face it and marks the spot. An area such as a country or province is outlined, and a road is drawn in orange. The globe is NMS (Nicque Mapping System) seen from space: it shows only what a planet shows (coastlines, country borders, rivers, lakes and mountain ranges, never street-level data) and has the same four modes as the Map: Street (thin white lines on black, like the rest of the Behavior modules), Night, Satellite and Terrain. The names of oceans, countries, mountain ranges and cities are written in the interface language. Cities and countries the program knows show up right away. Everything else is looked up in OpenStreetMap data, which needs an internet connection. The expand button opens a window where you can drag to turn the globe and use the wheel to zoom. The latitude, longitude and name come out on the right.':
    '从“地点”引脚（或“默认地点”设置）读取地点，将地球仪转向它并标出位置；国家或省份等区域会画出轮廓，道路则以橙色画出。地球仪就是从太空看到的 NMS（Nicque 地图系统）：只显示行星本身会显示的内容（海岸线、国界、河流、湖泊和山脉，没有街道级数据），并且和地图一样有四种模式：街道（黑底细白线，与其他行为模块风格一致）、夜间、卫星和地形。海洋、国家、山脉和城市的名称使用界面语言书写。程序已知的城市和国家会立即显示，其他内容则在 OpenStreetMap 数据中查找，需要联网。点击展开按钮会打开一个窗口，可在其中拖动来转动地球仪，并用滚轮缩放。纬度、经度和名称从右侧输出。',
  'Globe mode': '地球仪模式',
  'Street is the program’s wire-frame: thin white lines on black. Night is a dark blue night globe. Satellite is Copernicus Sentinel-2 imagery. Terrain is relief: elevation and hill shade.': '“街道”是程序自己的线框：黑底细白线；“夜间”是深蓝色的夜间地球仪；“卫星”是哥白尼 Sentinel-2 影像；“地形”是地势图：高程与山体阴影。',
  'Writes the names of oceans, countries, mountain ranges and cities on the globe, in the interface language. Off shows the picture alone.': '在地球仪上写出海洋、国家、山脉和城市的名称，使用界面语言。关闭时只显示画面。',
  // Docs of the two nodes
  'Press Run. Cities and countries the program knows appear at once; other places are looked up in OpenStreetMap data by NMS, the Nicque Mapping System.': '按“运行”。程序已知的城市和国家会立即出现；其他地点由 NMS（Nicque 地图系统）在 OpenStreetMap 数据中查找。',
  'Pick the look with **Map mode**: Street, Night, Satellite or Terrain. **Show labels** turns the names off.': '用**地图模式**选择外观：街道、夜间、卫星或地形。**显示标注**可以关掉名称。',
  'Write a road with its section or lane to highlight just that part: “Zhongxiao E Rd Sec 3, Taipei” or “台北市忠孝東路三段”. Without a section the whole road is highlighted in orange.': '把道路连同路段或巷弄一起写出来，就只高亮那一部分：“Zhongxiao E Rd Sec 3, Taipei”或“台北市忠孝東路三段”。不写路段时，整条路都会以橙色高亮。',
  'Traditional and Simplified Chinese names are the same place: “台北市忠孝東路” and “台北市忠孝东路” show the same road.': '繁体和简体中文的名称是同一个地点：“台北市忠孝東路”和“台北市忠孝东路”显示的是同一条路。',
  'The map data, the imagery and the look-up of places that aren’t built in need an internet connection.': '地图数据、影像以及程序未内置地点的查找都需要联网。',
  'Satellite mode reads Copernicus Sentinel-2. To use your own Copernicus Data Space Ecosystem configuration, store its instance id under the browser storage key nicque.cdse.': '卫星模式读取哥白尼 Sentinel-2。若要使用你自己的哥白尼数据空间生态系统（CDSE）配置，请把它的实例 ID 存入浏览器存储键 nicque.cdse。',
  'Dark matches the program; Light is a light street map. Only Street mode uses it.': '深色与程序一致；浅色是浅色街道地图。只有“街道”模式使用。',
  'Street, Night, Satellite or Terrain.': '街道、夜间、卫星或地形。',
  'Names in the interface language, and under them in the language of the place.': '名称使用界面语言，其下方是当地语言的名称。',
  'Black map with grey streets, like the rest of the program.': '黑色地图配灰色街道，与程序其他部分一致。',
  'A light street map.': '浅色街道地图。',
  'The program’s own black map.': '程序自己的黑色地图。',
  'A dark blue night map.': '深蓝色的夜间地图。',
  'Copernicus Sentinel-2 imagery, with streets and names over it when labels are on.': '哥白尼 Sentinel-2 影像；开启标注时，街道和名称会叠加在上面。',
  'Relief: elevation colours and hill shade, with water.': '地势图：高程配色和山体阴影，并带有水系。',
  'Places the program doesn’t know (provinces, districts, addresses) are looked up in OpenStreetMap data and need an internet connection.': '程序未内置的地点（省份、区县、地址）在 OpenStreetMap 数据中查找，需要联网。',
  'The globe shows what a planet shows: coastlines, borders, rivers, lakes and mountain ranges, never streets. **Globe mode** gives it the same four looks as the Map.': '地球仪只显示行星本身会显示的内容：海岸线、国界、河流、湖泊和山脉，没有街道。**地球仪模式**为它提供与地图相同的四种外观。',
  'A road is drawn on the globe in orange; zoom in with the Map to see it.': '道路会以橙色画在地球仪上；放大请用地图查看。',
  'Names of oceans, countries, ranges and cities.': '海洋、国家、山脉和城市的名称。',
  'Thin white lines on black.': '黑底细白线。',
  'A dark blue night globe.': '深蓝色的夜间地球仪。',
  'Copernicus Sentinel-2 imagery.': '哥白尼 Sentinel-2 影像。',
  'Relief: elevation colours and hill shade.': '地势图：高程配色和山体阴影。',
};
