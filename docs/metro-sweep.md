# Metro sweep

Every metro system in Wikidata's list of rapid transit systems (the list behind Wikipedia's “List of metro systems”), every line of it parsed and drawn by the real NMS code (`readRoutes` → `segmentsOf` → `drawTransit`) at zoom 8–18.
Repeat it: `node scripts/metro-sweep.mjs list && node scripts/metro-sweep.mjs fetch 30` (resumable, needs the network once), then `WRITE_REPORT=1 npx vitest run src/nms/metro.sweep.test.ts` (offline).

Systems listed: 318 (303 with a position). Checked from a fixture: 125. **ok: 95**, problems: 0, no metro routes in OpenStreetMap around the position: 30, not yet fetched: 178.

| System | Country | Lines | Segments | Status |
|---|---|---:|---:|---|
| Algiers Metro | Algeria | 4 | 23 | ok |
| Oran Metro | Algeria | 0 | 0 | no subway/light-rail/monorail routes in OSM here |
| Buenos Aires Underground | Argentina | 8 | 199 | ok |
| Córdoba Metro | Argentina | 0 | 0 | no subway/light-rail/monorail routes in OSM here |
| Yerevan Metro | Armenia | 4 | 36 | ok |
| Vienna metro | Austria | 6 | 719 | ok |
| Wiener Stadtbahn | Austria | 6 | 719 | ok |
| Baku Metro | Azerbaijan | 4 | 29 | ok |
| Dhaka Metro Rail | Bangladesh | 2 | 13 | ok |
| Dhaka Subway | Bangladesh | 2 | 13 | ok |
| Minsk Metro | Belarus | 4 | 29 | ok |
| Brussels Metro | Belgium | 4 | 417 | ok |
| Belo Horizonte Metro | Brazil | 2 | 117 | ok |
| Federal District Metro | Brazil | 2 | 167 | ok |
| Fortaleza Metro | Brazil | 4 | 134 | ok |
| Goiânia Metro | Brazil | 0 | 0 | no subway/light-rail/monorail routes in OSM here |
| Metrô de Curitiba | Brazil | 0 | 0 | no subway/light-rail/monorail routes in OSM here |
| Porto Alegre Metro | Brazil | 3 | 93 | ok |
| Recife Metro | Brazil | 10 | 433 | ok |
| Rio de Janeiro Metro | Brazil | 5 | 169 | ok |
| Salvador Metro | Brazil | 2 | 108 | ok |
| São Paulo Metrô | Brazil | 9 | 192 | ok |
| Sofia Metro | Bulgaria | 8 | 328 | ok |
| GO-ALRT | Canada | 11 | 281 | ok |
| Montreal Metro | Canada | 11 | 226 | ok |
| Toronto subway | Canada | 11 | 281 | ok |
| Metro de Concepción | Chile | 0 | 0 | no subway/light-rail/monorail routes in OSM here |
| Q6012020 | Chile | 0 | 0 | no subway/light-rail/monorail routes in OSM here |
| Santiago Metro | Chile | 17 | 106 | ok |
| Bogotá Metro | Colombia | 3 | 41 | ok |
| Medellín Metro | Colombia | 2 | 34 | ok |
| Zagreb Metro | Croatia | 0 | 0 | no subway/light-rail/monorail routes in OSM here |
| Prague Metro | Czech Republic | 3 | 482 | ok |
| Santo Domingo Metro | Dominican Republic | 2 | 26 | ok |
| Quito Metro | Ecuador | 1 | 19 | ok |
| Alexandria Metro | Egypt | 1 | 2 | ok |
| Cairo Metro | Egypt | 5 | 189 | ok |
| Helsinki Metro | Finland | 7 | 403 | ok |
| Bordeaux Metro | France | 0 | 0 | no subway/light-rail/monorail routes in OSM here |
| Lyon Metro | France | 5 | 181 | ok |
| Marseille Metro | France | 2 | 113 | ok |
| Paris Métro | France | 21 | 864 | ok |
| Tbilisi Metro | Georgia | 2 | 18 | ok |
| Berlin U-Bahn | Germany | 25 | 4914 | ok |
| Hamburg U-Bahn | Germany | 8 | 2402 | ok |
| Munich U-Bahn | Germany | 8 | 297 | ok |
| Nord-Süd Stadtbahn | Germany | 8 | 646 | ok |
| Nuremberg U-Bahn | Germany | 0 | 0 | not fetched yet |
| Athens Metro | Greece | 3 | 266 | ok |
| Thessaloniki Metro | Greece | 0 | 0 | not fetched yet |
| Budapest Metro | Hungary | 0 | 0 | not fetched yet |
| Agra Metro | India | 1 | 6 | ok |
| Ahmedabad Metro | India | 4 | 42 | ok |
| Bareilly Metro | India | 0 | 0 | no subway/light-rail/monorail routes in OSM here |
| Bhopal Metro | India | 1 | 4 | ok |
| Chandigarh Metro | India | 0 | 0 | no subway/light-rail/monorail routes in OSM here |
| Chennai Mass Rapid Transit System | India | 9 | 111 | ok |
| Chennai Metro | India | 9 | 111 | ok |
| Coimbatore Metro | India | 0 | 0 | no subway/light-rail/monorail routes in OSM here |
| Dehradun Metro | India | 0 | 0 | not fetched yet |
| Delhi Metro | India | 0 | 0 | not fetched yet |
| Guwahati Metro | India | 0 | 0 | not fetched yet |
| Hyderabad Metro | India | 6 | 91 | ok |
| Indore Metro | India | 1 | 52 | ok |
| Jabalpur Metro | India | 0 | 0 | no subway/light-rail/monorail routes in OSM here |
| Jaipur Metro | India | 0 | 0 | not fetched yet |
| Kanpur Metro | India | 2 | 10 | ok |
| Kanpur Monorail | India | 2 | 10 | ok |
| Kochi Metro | India | 1 | 45 | ok |
| Kolkata Metro | India | 10 | 64 | ok |
| Lucknow Metro | India | 2 | 14 | ok |
| Ludhiana Metro | India | 0 | 0 | no subway/light-rail/monorail routes in OSM here |
| Madurai Metro | India | 0 | 0 | no subway/light-rail/monorail routes in OSM here |
| Meerut Metro | India | 6 | 221 | ok |
| Mumbai Metro | India | 16 | 81 | ok |
| Nagpur Metro Rail | India | 0 | 0 | not fetched yet |
| Namma Metro | India | 0 | 0 | not fetched yet |
| Navi Mumbai Metro | India | 16 | 81 | ok |
| Noida Metro | India | 30 | 475 | ok |
| Patna Metro | India | 0 | 0 | not fetched yet |
| Prayagraj Metro | India | 0 | 0 | no subway/light-rail/monorail routes in OSM here |
| Pune Metro | India | 3 | 118 | ok |
| Ranchi Metro | India | 0 | 0 | no subway/light-rail/monorail routes in OSM here |
| Srinagar Metro | India | 0 | 0 | no subway/light-rail/monorail routes in OSM here |
| Surat Metro | India | 0 | 0 | no subway/light-rail/monorail routes in OSM here |
| Thane Metro | India | 0 | 0 | not fetched yet |
| Tiruchirappalli Metro | India | 0 | 0 | no subway/light-rail/monorail routes in OSM here |
| Varanasi Metro | India | 0 | 0 | not fetched yet |
| Vijayawada Metro | India | 0 | 0 | no subway/light-rail/monorail routes in OSM here |
| Visakhapatnam Metro | India | 0 | 0 | no subway/light-rail/monorail routes in OSM here |
| Bali MRT | Indonesia | 0 | 0 | no subway/light-rail/monorail routes in OSM here |
| Jakarta MRT | Indonesia | 11 | 91 | ok |
| Ahvaz Metro | Iran | 0 | 0 | not fetched yet |
| Isfahan Metro | Iran | 2 | 9 | ok |
| Karaj Metro | Iran | 2 | 13 | ok |
| Kermanshah Metro | Iran | 0 | 0 | no subway/light-rail/monorail routes in OSM here |
| Mashhad Urban Railway | Iran | 3 | 35 | ok |
| Qom Monorail | Iran | 0 | 0 | not fetched yet |
| Qom Urban Railway | Iran | 0 | 0 | not fetched yet |
| Shiraz Metro | Iran | 2 | 11 | ok |
| Tabriz Metro | Iran | 2 | 20 | ok |
| Tehran Metro | Iran | 6 | 183 | ok |
| Tel Aviv Metro | Israel | 3 | 44 | ok |
| Catania Metro | Italy | 0 | 0 | not fetched yet |
| Genoa Metro | Italy | 6 | 52 | ok |
| Milan Metro | Italy | 0 | 0 | not fetched yet |
| Naples Metro | Italy | 0 | 0 | not fetched yet |
| Palermo Ring Railway | Italy | 0 | 0 | not fetched yet |
| Rome Metro | Italy | 0 | 0 | not fetched yet |
| Abidjan Metro | Ivory Coast | 1 | 17 | ok |
| Astram Line | Japan | 3 | 18 | ok |
| Fukuoka City Subway | Japan | 0 | 0 | not fetched yet |
| Kawasaki Municipal Subway | Japan | 0 | 0 | not fetched yet |
| Kobe City Subway | Japan | 0 | 0 | not fetched yet |
| Kyoto Municipal Subway | Japan | 18 | 456 | ok |
| Nagoya Municipal Subway | Japan | 0 | 0 | not fetched yet |
| Osaka Metro | Japan | 35 | 677 | ok |
| Osaka Municipal Subway | Japan | 0 | 0 | not fetched yet |
| Sapporo Municipal Subway | Japan | 5 | 46 | ok |
| Sendai Subway | Japan | 0 | 0 | not fetched yet |
| Toei Subway | Japan | 97 | 3552 | ok |
| Tokyo Metro | Japan | 93 | 3408 | ok |
| Tokyo subway | Japan | 93 | 3408 | ok |
| Yokohama Municipal Subway | Japan | 0 | 0 | not fetched yet |
| Almaty Metro | Kazakhstan | 1 | 7 | ok |
| Q2637564 | Kyrgyzstan | 0 | 0 | no subway/light-rail/monorail routes in OSM here |
| Riga Metro | Latvia | 0 | 0 | not fetched yet |
| Tripoli Metro | Libya | 0 | 0 | not fetched yet |
| Vilnius Metro | Lithuania | 0 | 0 | no subway/light-rail/monorail routes in OSM here |
| Bandar Utama LRT Station | Malaysia | 14 | 487 | ok |
| Mass Rapid Transit | Malaysia | 5 | 145 | ok |
| Mexico City Metro | Mexico | 27 | 302 | ok |
| Ulaanbaatar Metro | Mongolia | 0 | 0 | not fetched yet |
| Casablanca metro (project) | Morocco | 0 | 0 | no subway/light-rail/monorail routes in OSM here |
| Yangon Urban Mass Rapid Transit | Myanmar | 14 | 399 | ok |
| Amsterdam Metro | Netherlands | 8 | 1091 | ok |
| Rotterdam Metro | Netherlands | 5 | 687 | ok |
| Pyŏngyang Metro | North Korea | 4 | 12 | ok |
| Oslo Metro | Norway | 0 | 0 | not fetched yet |
| Quetta Mass transit train | Pakistan | 0 | 0 | not fetched yet |
| Panama Metro | Panama | 0 | 0 | not fetched yet |
| Baotou Metro | People's Republic of China | 0 | 0 | no subway/light-rail/monorail routes in OSM here |
| Beijing Subway | People's Republic of China | 33 | 610 | ok |
| Bengbu Metro | People's Republic of China | 0 | 0 | no subway/light-rail/monorail routes in OSM here |
| Changsha Metro | People's Republic of China | 15 | 94 | ok |
| Changzhou Metro | People's Republic of China | 0 | 0 | not fetched yet |
| Chengdu Metro | People's Republic of China | 25 | 330 | ok |
| Chongqing Rail Transit | People's Republic of China | 19 | 816 | ok |
| Dalian Metro | People's Republic of China | 12 | 316 | ok |
| Dongguan Rail Transit | People's Republic of China | 23 | 834 | ok |
| Foshan Metro | People's Republic of China | 31 | 833 | ok |
| Fuzhou Metro | People's Republic of China | 8 | 79 | ok |
| Ganzhou Metro | People's Republic of China | 0 | 0 | not fetched yet |
| Guang'an Rail Transit | People's Republic of China | 0 | 0 | no subway/light-rail/monorail routes in OSM here |
| Guangzhou Metro | People's Republic of China | 35 | 995 | ok |
| Guilin Rail Transit | People's Republic of China | 0 | 0 | not fetched yet |
| Guiyang Metro | People's Republic of China | 6 | 106 | ok |
| Haikou Metro | People's Republic of China | 0 | 0 | not fetched yet |
| Hangzhou Metro | People's Republic of China | 34 | 412 | ok |
| Harbin Metro | People's Republic of China | 6 | 16 | ok |
| Hefei Metro | People's Republic of China | 13 | 73 | ok |
| Hengyang Metro | People's Republic of China | 0 | 0 | no subway/light-rail/monorail routes in OSM here |
| Hohhot Metro | People's Republic of China | 0 | 0 | not fetched yet |
| Jiaxing Metro | People's Republic of China | 0 | 0 | not fetched yet |
| Jinan Metro | People's Republic of China | 0 | 0 | not fetched yet |
| Jinhua Rail Transit | People's Republic of China | 0 | 0 | not fetched yet |
| Jiujiang Metro | People's Republic of China | 0 | 0 | not fetched yet |
| Kunming Metro | People's Republic of China | 0 | 0 | not fetched yet |
| Lanzhou Metro | People's Republic of China | 0 | 0 | not fetched yet |
| Linyi Rail Transit | People's Republic of China | 0 | 0 | not fetched yet |
| Luoyang Subway | People's Republic of China | 0 | 0 | not fetched yet |
| Mass Transit Railway | People's Republic of China | 0 | 0 | not fetched yet |
| MTR | People's Republic of China | 0 | 0 | not fetched yet |
| Nanchang Metro | People's Republic of China | 0 | 0 | not fetched yet |
| Nanjing Metro | People's Republic of China | 0 | 0 | not fetched yet |
| Nanning Rail Transit | People's Republic of China | 0 | 0 | not fetched yet |
| Nantong Rail Transit | People's Republic of China | 0 | 0 | not fetched yet |
| Ningbo Rail Transit | People's Republic of China | 0 | 0 | not fetched yet |
| Qingdao Metro | People's Republic of China | 0 | 0 | not fetched yet |
| Shanghai Metro | People's Republic of China | 0 | 0 | not fetched yet |
| Shantou Metro | People's Republic of China | 0 | 0 | not fetched yet |
| Shaoxing Metro | People's Republic of China | 0 | 0 | not fetched yet |
| Shenyang Metro | People's Republic of China | 0 | 0 | not fetched yet |
| Shenzhen Metro | People's Republic of China | 0 | 0 | not fetched yet |
| Shijiazhuang Metro | People's Republic of China | 0 | 0 | not fetched yet |
| Suzhou Metro | People's Republic of China | 0 | 0 | not fetched yet |
| Taiyuan Metro | People's Republic of China | 0 | 0 | not fetched yet |
| Tianjin Metro | People's Republic of China | 0 | 0 | not fetched yet |
| Ürümqi Metro | People's Republic of China | 0 | 0 | not fetched yet |
| Wuhan Metro | People's Republic of China | 0 | 0 | not fetched yet |
| Wuhu Rail Transit | People's Republic of China | 0 | 0 | not fetched yet |
| Wuxi Metro | People's Republic of China | 0 | 0 | not fetched yet |
| Xi'an Metro | People's Republic of China | 0 | 0 | not fetched yet |
| Xiamen Metro | People's Republic of China | 0 | 0 | not fetched yet |
| Xining Metro | People's Republic of China | 0 | 0 | not fetched yet |
| Xuzhou Metro | People's Republic of China | 0 | 0 | not fetched yet |
| Yantai Rail Transit | People's Republic of China | 0 | 0 | not fetched yet |
| Yichang Metro | People's Republic of China | 0 | 0 | not fetched yet |
| Yinchuan Metro | People's Republic of China | 0 | 0 | not fetched yet |
| Zhengzhou Metro | People's Republic of China | 0 | 0 | not fetched yet |
| Zhuhai Metro | People's Republic of China | 0 | 0 | not fetched yet |
| Huancayo Metro | Peru | 0 | 0 | not fetched yet |
| Lima and Callao Subway | Peru | 0 | 0 | not fetched yet |
| Cebu Light Rail Transit System | Philippines | 0 | 0 | not fetched yet |
| Manila Metro Rail Transit System | Philippines | 0 | 0 | not fetched yet |
| metro in Kraków | Poland | 0 | 0 | not fetched yet |
| metro in Wrocław | Poland | 0 | 0 | not fetched yet |
| Warsaw Metro | Poland | 0 | 0 | not fetched yet |
| Algarve Metrobus | Portugal | 0 | 0 | not fetched yet |
| Lisbon Metro | Portugal | 0 | 0 | not fetched yet |
| Dublin Metro | Republic of Ireland | 0 | 0 | not fetched yet |
| Bucharest Metro | Romania | 0 | 0 | not fetched yet |
| Cluj-Napoca Metro | Romania | 0 | 0 | not fetched yet |
| Chelyabinsk Metro | Russia | 0 | 0 | not fetched yet |
| Kazan Metro | Russia | 0 | 0 | not fetched yet |
| Krasnoyarsk Metro | Russia | 0 | 0 | not fetched yet |
| Metro-2 | Russia | 0 | 0 | not fetched yet |
| Moscow Metro | Russia | 0 | 0 | not fetched yet |
| Nizhny Novgorod Metro | Russia | 0 | 0 | not fetched yet |
| Novosibirsk Metro | Russia | 0 | 0 | not fetched yet |
| Omsk Metro | Russia | 0 | 0 | not fetched yet |
| Perm Metro | Russia | 0 | 0 | not fetched yet |
| Q4422355 | Russia | 0 | 0 | not fetched yet |
| Rostov Metro | Russia | 0 | 0 | not fetched yet |
| Saint Petersburg Metro | Russia | 0 | 0 | not fetched yet |
| Samara Metro | Russia | 0 | 0 | not fetched yet |
| Ufa Metro | Russia | 0 | 0 | not fetched yet |
| Yekaterinburg Metro | Russia | 0 | 0 | not fetched yet |
| Dammam Metro | Saudi Arabia | 0 | 0 | not fetched yet |
| Jeddah metro | Saudi Arabia | 0 | 0 | not fetched yet |
| Mecca Metro | Saudi Arabia | 0 | 0 | not fetched yet |
| Medina Metro | Saudi Arabia | 0 | 0 | not fetched yet |
| Qiddiya high-speed rail | Saudi Arabia | 0 | 0 | not fetched yet |
| Riyadh Metro | Saudi Arabia | 0 | 0 | not fetched yet |
| Belgrade Metro | Serbia | 0 | 0 | not fetched yet |
| Mass Rapid Transit | Singapore | 0 | 0 | not fetched yet |
| Bratislava Metro | Slovakia | 0 | 0 | not fetched yet |
| Busan Metro | South Korea | 0 | 0 | not fetched yet |
| Daegu Metropolitan Subway | South Korea | 0 | 0 | not fetched yet |
| Daejeon Metro | South Korea | 0 | 0 | not fetched yet |
| Gwangju Metro | South Korea | 0 | 0 | not fetched yet |
| Incheon Subway | South Korea | 0 | 0 | not fetched yet |
| Seoul Metropolitan Subway | South Korea | 0 | 0 | not fetched yet |
| Seoul Subway | South Korea | 0 | 0 | not fetched yet |
| Barcelona Metro | Spain | 0 | 0 | not fetched yet |
| Madrid Metro | Spain | 0 | 0 | not fetched yet |
| Metro Bilbao | Spain | 0 | 0 | not fetched yet |
| Metrovalencia | Spain | 0 | 0 | not fetched yet |
| Palma Metro | Spain | 0 | 0 | not fetched yet |
| Seville Metro | Spain | 0 | 0 | not fetched yet |
| Stockholm Metro | Sweden | 0 | 0 | not fetched yet |
| Lausanne Metro | Switzerland | 0 | 0 | not fetched yet |
| Kaohsiung Metro | Taiwan | 0 | 0 | not fetched yet |
| Taoyuan Metro | Taiwan | 0 | 0 | not fetched yet |
| Dushanbe Metro | Tajikistan | 0 | 0 | not fetched yet |
| BTS Skytrain | Thailand | 0 | 0 | not fetched yet |
| Lavalin Skytrain | Thailand | 0 | 0 | not fetched yet |
| MRT | Thailand | 0 | 0 | not fetched yet |
| Adana Metro | Turkey | 0 | 0 | not fetched yet |
| Ankara Metro | Turkey | 0 | 0 | not fetched yet |
| Gaziantep Metro | Turkey | 0 | 0 | not fetched yet |
| Istanbul Metro | Turkey | 0 | 0 | not fetched yet |
| İzmir Metro | Turkey | 0 | 0 | not fetched yet |
| Kocaeli Metro | Turkey | 0 | 0 | not fetched yet |
| Konya Metro | Turkey | 0 | 0 | not fetched yet |
| Mersin Metro | Turkey | 0 | 0 | not fetched yet |
| Dnipro Metro | Ukraine | 0 | 0 | not fetched yet |
| Kharkiv Metro | Ukraine | 0 | 0 | not fetched yet |
| Kyiv Metro | Ukraine | 0 | 0 | not fetched yet |
| Abu Dhabi Metro | United Arab Emirates | 0 | 0 | not fetched yet |
| Sharjah Metro | United Arab Emirates | 0 | 0 | not fetched yet |
| Glasgow Subway | United Kingdom | 0 | 0 | not fetched yet |
| Hertfordshire Essex Rapid Transit | United Kingdom | 0 | 0 | not fetched yet |
| London Underground | United Kingdom | 0 | 0 | not fetched yet |
| Night Tube | United Kingdom | 0 | 0 | not fetched yet |
| Baltimore Metro SubwayLink | United States | 0 | 0 | not fetched yet |
| Bay Area Rapid Transit | United States | 0 | 0 | not fetched yet |
| Beach Pneumatic Transit | United States | 0 | 0 | not fetched yet |
| Chicago "L" | United States | 0 | 0 | not fetched yet |
| Davis-Salt Lake City Community Connector | United States | 0 | 0 | not fetched yet |
| Las Vegas Monorail | United States | 0 | 0 | not fetched yet |
| Los Angeles Metro Rail | United States | 0 | 0 | not fetched yet |
| MARTA rail | United States | 0 | 0 | not fetched yet |
| MBTA subway | United States | 0 | 0 | not fetched yet |
| MetroMoves | United States | 0 | 0 | not fetched yet |
| Miami Metrorail | United States | 0 | 0 | not fetched yet |
| New York City Subway | United States | 0 | 0 | not fetched yet |
| Port Authority Trans-Hudson | United States | 0 | 0 | not fetched yet |
| Rochester Subway | United States | 0 | 0 | not fetched yet |
| RTA Rapid Transit | United States | 0 | 0 | not fetched yet |
| SEPTA Metro | United States | 0 | 0 | not fetched yet |
| Skyline | United States | 0 | 0 | not fetched yet |
| Staten Island Railway | United States | 0 | 0 | not fetched yet |
| Tren Urbano | United States | 0 | 0 | not fetched yet |
| Washington Metro | United States | 0 | 0 | not fetched yet |
| Q10329249 | Uruguay | 0 | 0 | not fetched yet |
| Tashkent Metro | Uzbekistan | 0 | 0 | not fetched yet |
| Caracas Metro | Venezuela | 0 | 0 | not fetched yet |
| Guarenas / Guatire Metro | Venezuela | 0 | 0 | not fetched yet |
| Los Teques Metro | Venezuela | 0 | 0 | not fetched yet |
| Hanoi Metro | Vietnam | 0 | 0 | not fetched yet |
| Ho Chi Minh City Metro | Vietnam | 0 | 0 | not fetched yet |
| Ho Chi Minh City Metro | Vietnam | 0 | 0 | not fetched yet |
