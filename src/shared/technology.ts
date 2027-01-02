export interface Technology {
  name: string;
  age: number;
  requires: string[];
  effect: string;
  advance?: number;
}

export const TECHNOLOGIES: Technology[] = [
  {"name": "兵舎", "age": 0, "requires": [], "effect": "兵舎の建設を解放する"},
  {"name": "槍の研究", "age": 0, "requires": ["兵舎"], "effect": "兵舎で槍装備を選べるようにし、対騎兵性能を高める"},
  {"name": "歩兵の陣形", "age": 0, "requires": ["兵舎"], "effect": "陣形を組んだ歩兵が正面からの攻撃に耐えやすくなる"},
  {"name": "パイク兵", "age": 0, "requires": ["槍の研究", "歩兵の陣形"], "effect": "対騎兵に優れる歩兵の派生を解放する"},
  {"name": "射程の強化", "age": 0, "requires": ["兵舎"], "effect": "弓兵の射程を延ばす"},
  {"name": "弩の研究", "age": 0, "requires": ["兵舎"], "effect": "一撃が強く、攻撃の間隔が長い弩を解放する"},
  {"name": "弓兵の陣形", "age": 0, "requires": ["兵舎"], "effect": "味方歩兵の後方で陣形を組んだ弓兵が狙いを維持しやすくなる"},
  {"name": "狙撃技術の研究", "age": 0, "requires": ["射程の強化", "弩の研究"], "effect": "弩を装備した部隊が静止しているとき、長距離からの攻撃を強化する"},
  {"name": "馬鎧の強化", "age": 0, "requires": ["兵舎"], "effect": "騎兵の耐久を上げる"},
  {"name": "馬の研究", "age": 0, "requires": ["兵舎"], "effect": "騎兵の平地での移動速度を上げる"},
  {"name": "戦術の研究", "age": 0, "requires": ["兵舎"], "effect": "移動後の初撃を強化する"},
  {"name": "鎧の軽量化", "age": 0, "requires": ["馬鎧の強化", "戦術の研究"], "effect": "馬鎧を着けた騎兵の移動性能を改善する"},
  {"name": "攻城兵器", "age": 0, "requires": ["兵舎"], "effect": "工兵に対建造物用の兵器を作る行動を解放する"},
  {"name": "砦", "age": 0, "requires": ["兵舎"], "effect": "指定地点に防衛拠点となる砦を建てられるようにする"},
  {"name": "防衛設備", "age": 0, "requires": ["兵舎"], "effect": "指定地点に柵などの小規模な防衛設備を作れるようにする"},
  {"name": "船", "age": 0, "requires": ["兵舎"], "effect": "工兵が部隊を運ぶ渡河用の船を作れるようにする"},
  {"name": "農業生産 I", "age": 0, "requires": [], "effect": "農地から得る季節収入を増やす"},
  {"name": "経済 I", "age": 0, "requires": [], "effect": "部隊の維持費を抑える。経済 II・III と合わせても基準の25%を下回らない"},
  {"name": "工業 I", "age": 0, "requires": [], "effect": "工兵が行う建設の所要時間を短縮する"},
  {"name": "近世への進化", "age": 0, "requires": ["兵舎", "槍の研究", "歩兵の陣形", "パイク兵", "射程の強化", "弩の研究", "狙撃技術の研究", "馬鎧の強化", "戦術の研究", "鎧の軽量化", "攻城兵器", "防衛設備", "船", "農業生産 I", "経済 I", "工業 I"], "effect": "チームに次の時代を解放", "advance": 1},
  {"name": "銃剣", "age": 1, "requires": ["火縄銃"], "effect": "銃兵系の既存・新規の部隊の近接戦を自動強化する。通常歩兵には銃を付与しない"},
  {"name": "歩兵装備 I", "age": 1, "requires": ["銃剣"], "effect": "歩兵の標準装備を強化する"},
  {"name": "火縄銃", "age": 1, "requires": ["火薬"], "effect": "銃兵の編成を解放する"},
  {"name": "マスケット銃", "age": 1, "requires": ["火縄銃"], "effect": "銃兵の火力を強化する"},
  {"name": "スコープ", "age": 1, "requires": ["マスケット銃"], "effect": "静止中の銃兵の遠距離攻撃を強化する"},
  {"name": "竜騎兵", "age": 1, "requires": [], "effect": "騎馬で移動し、下馬して戦う派生を解放する"},
  {"name": "銃騎兵", "age": 1, "requires": ["火縄銃", "竜騎兵"], "effect": "銃を使う機動部隊の編成を解放する"},
  {"name": "高機動偵察", "age": 1, "requires": ["銃騎兵"], "effect": "偵察に特化し、通常の部隊より大幅に速く移動できるユニットを解放する"},
  {"name": "大砲", "age": 1, "requires": ["火薬"], "effect": "工兵の対建造物向けの選択肢を増やす"},
  {"name": "短距離トンネル", "age": 1, "requires": ["大砲"], "effect": "指定地点を結ぶ短い移動経路を作れるようにする"},
  {"name": "塹壕", "age": 1, "requires": ["大砲"], "effect": "指定地点に部隊を守る塹壕を作れるようにする"},
  {"name": "火薬", "age": 1, "requires": [], "effect": "火器と近世技術の研究を解放する"},
  {"name": "工業 II", "age": 1, "requires": ["火薬"], "effect": "工兵が行う建設をさらに速める"},
  {"name": "経済 II", "age": 1, "requires": ["火薬"], "effect": "部隊の維持費をさらに抑える"},
  {"name": "農業生産 II", "age": 1, "requires": ["火薬"], "effect": "農地から得る季節収入をさらに増やす"},
  {"name": "簡易機械", "age": 1, "requires": ["工業 II", "経済 II", "農業生産 II"], "effect": "農地や研究施設の建設時間を短縮する"},
  {"name": "近代への進化", "age": 1, "requires": ["銃剣", "歩兵装備 I", "火縄銃", "マスケット銃", "竜騎兵", "銃騎兵", "大砲", "塹壕", "火薬", "工業 II", "経済 II", "農業生産 II", "簡易機械"], "effect": "チームに次の時代を解放", "advance": 2},
  {"name": "ブローバック方式", "age": 2, "requires": [], "effect": "銃兵の攻撃間隔を短縮する"},
  {"name": "ガス圧動作方式", "age": 2, "requires": [], "effect": "銃兵の継続火力を強化する"},
  {"name": "ガトリング機構", "age": 2, "requires": ["ガス圧動作方式"], "effect": "広い範囲を継続して守れる派生を解放する"},
  {"name": "歩兵装備 II", "age": 2, "requires": ["ブローバック方式", "ガス圧動作方式"], "effect": "歩兵・銃兵の標準装備を強化する"},
  {"name": "機械化騎兵", "age": 2, "requires": ["蒸気機関"], "effect": "地上を高速移動できる機兵の編成を解放する"},
  {"name": "戦車 I", "age": 2, "requires": ["機械化騎兵"], "effect": "耐久を重視した機兵の派生を解放する"},
  {"name": "戦車 II", "age": 2, "requires": ["戦車 I"], "effect": "戦車の性能を強化する"},
  {"name": "航空偵察", "age": 2, "requires": ["内燃機関"], "effect": "空から指定範囲を一時観測する支援行動を解放する。専用の部隊や兵舎枠は不要"},
  {"name": "浮体橋梁", "age": 2, "requires": [], "effect": "浮体橋梁の建設を解放する。通常の橋より速く施工でき、耐久は低い"},
  {"name": "対戦車防衛設備", "age": 2, "requires": ["浮体橋梁"], "effect": "機兵の進行を抑える防衛設備を解放する"},
  {"name": "蒸気機関", "age": 2, "requires": [], "effect": "機械化騎兵と近代技術の研究を解放する"},
  {"name": "工業 III", "age": 2, "requires": ["蒸気機関"], "effect": "工兵が行う建設をさらに速める"},
  {"name": "経済 III", "age": 2, "requires": ["蒸気機関"], "effect": "部隊の維持費をさらに抑える"},
  {"name": "農業生産 III", "age": 2, "requires": ["蒸気機関"], "effect": "農地から得る季節収入をさらに増やす"},
  {"name": "内燃機関", "age": 2, "requires": ["工業 III", "経済 III", "農業生産 III"], "effect": "航空偵察を解放し、既存・新規の機兵の平地での移動速度も上げる"},
];

export const TECHNOLOGY = new Map(TECHNOLOGIES.map(entry => [entry.name, entry]));
