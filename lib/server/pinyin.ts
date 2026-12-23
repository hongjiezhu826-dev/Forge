/** Char-by-char pinyin for account usernames. Chinese names are written surname-first, so table order is already correct. */
const TABLE: Record<string, string> = {
 // Common surnames
 王:"wang",李:"li",张:"zhang",刘:"liu",陈:"chen",杨:"yang",黄:"huang",赵:"zhao",吴:"wu",周:"zhou",
 徐:"xu",孙:"sun",马:"ma",朱:"zhu",胡:"hu",郭:"guo",何:"he",高:"gao",林:"lin",罗:"luo",
 郑:"zheng",梁:"liang",谢:"xie",宋:"song",唐:"tang",许:"xu",韩:"han",冯:"feng",邓:"deng",曹:"cao",
 彭:"peng",曾:"zeng",肖:"xiao",田:"tian",董:"dong",潘:"pan",袁:"yuan",蔡:"cai",蒋:"jiang",余:"yu",
 于:"yu",杜:"du",叶:"ye",程:"cheng",苏:"su",魏:"wei",吕:"lv",丁:"ding",任:"ren",沈:"shen",
 姚:"yao",卢:"lu",姜:"jiang",崔:"cui",钟:"zhong",谭:"tan",陆:"lu",汪:"wang",范:"fan",金:"jin",
 石:"shi",廖:"liao",贾:"jia",夏:"xia",韦:"wei",付:"fu",方:"fang",白:"bai",邹:"zou",孟:"meng",
 熊:"xiong",秦:"qin",邱:"qiu",江:"jiang",尹:"yin",薛:"xue",闫:"yan",段:"duan",雷:"lei",侯:"hou",
 龙:"long",史:"shi",陶:"tao",黎:"li",贺:"he",顾:"gu",毛:"mao",郝:"hao",龚:"gong",邵:"shao",
 万:"wan",钱:"qian",严:"yan",覃:"qin",武:"wu",戴:"dai",莫:"mo",孔:"kong",向:"xiang",汤:"tang",
 // Current roster and frequent given-name characters
 祝:"zhu",宏:"hong",杰:"jie",项:"xiang",才:"cai",智:"zhi",虞:"yu",盛:"sheng",超:"chao",文:"wen",
 斌:"bin",仲:"zhong",益:"yi",萍:"ping",梦:"meng",青:"qing",伟:"wei",平:"ping",章:"zhang",永:"yong",
 珊:"shan",强:"qiang",丹:"dan",妮:"ni",思:"si",莹:"ying",楼:"lou",珏:"jue",毅:"yi",坚:"jian",
 安:"an",墨:"mo",儒:"ru",华:"hua",国:"guo",建:"jian",健:"jian",明:"ming",志:"zhi",军:"jun",海:"hai",
 春:"chun",秋:"qiu",冬:"dong",丽:"li",芳:"fang",娜:"na",静:"jing",敏:"min",磊:"lei",洋:"yang",
 勇:"yong",艳:"yan",涛:"tao",秀:"xiu",英:"ying",霞:"xia",兰:"lan",梅:"mei",竹:"zhu",菊:"ju",
 鹏:"peng",飞:"fei",波:"bo",辉:"hui",刚:"gang",荣:"rong",桂:"gui",琳:"lin",雪:"xue",晨:"chen",
 宇:"yu",浩:"hao",凯:"kai",旭:"xu",宁:"ning",欣:"xin",怡:"yi",子:"zi",梓:"zi",雨:"yu",
 诗:"shi",涵:"han",嘉:"jia",琪:"qi",瑶:"yao",彤:"tong",峰:"feng",锐:"rui",昊:"hao",然:"ran",
 奕:"yi",辰:"chen",熙:"xi",泽:"ze",铭:"ming",轩:"xuan",睿:"rui",博:"bo",正:"zheng",成:"cheng",
 立:"li",新:"xin",兴:"xing",富:"fu",贵:"gui",祥:"xiang",瑞:"rui",福:"fu",禄:"lu",康:"kang",
 泰:"tai",昌:"chang",顺:"shun",达:"da",中:"zhong",学:"xue",书:"shu",庆:"qing",元:"yuan",光:"guang",
 耀:"yao",祖:"zu",宗:"zong",世:"shi",传:"chuan",家:"jia",维:"wei",启:"qi",克:"ke",振:"zhen",
 大:"da",小:"xiao",少:"shao",红:"hong",玉:"yu",良:"liang",双:"shuang",全:"quan",连:"lian",
};
/** Returns lowercase pinyin of a Chinese name, or null when any character is unmapped. */
export function toPinyin(name: string): string | null {
 const trimmed = name.trim();
 if (!trimmed) return null;
 let output = "";
 for (const char of trimmed) {
  if (/[a-zA-Z0-9]/.test(char)) { output += char.toLowerCase(); continue; }
  const mapped = TABLE[char];
  if (!mapped) return null;
  output += mapped;
 }
 return output || null;
}
