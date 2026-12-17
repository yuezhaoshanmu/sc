#!/usr/bin/env python3
"""
Extract and cross-verify the 3,000-word Jiangxi Zhuanshengben English corpus
from the original HTML and DOCX source files.

Outputs: data/words-3000.json
"""
import json
import os
import re
import sys
import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
HTML_PATH = ROOT / "江西专升本英语_3000词自测与词频查询.html"
DOCX_PATH = ROOT / "江西专升本英语_3000词分级背诵与专项训练.docx"
OUT_PATH = ROOT / "data" / "words-3000.json"

RANGES = {
    "A": (0, 300),
    "B": (300, 1275),
    "C": (1275, 2775),
    "G": (2775, 3000),
}

# Curated high-frequency Chinese synonym aliases (supplemental, clearly tagged)
CURATED_ZH_SYNONYMS = {
    "important": ["重要", "重要的", "重大", "有重大影响的"],
    "increase": ["增加", "增长", "增多", "提高", "上升"],
    "reduce": ["减少", "降低", "缩小", "减轻"],
    "improve": ["改善", "提高", "改进", "提升"],
    "environment": ["环境", "自然环境", "周围环境"],
    "develop": ["发展", "培养", "开发", "研制"],
    "require": ["要求", "需要", "规定"],
    "provide": ["提供", "供给", "供应"],
    "suggest": ["建议", "暗示", "表明", "提议"],
    "consider": ["考虑", "认为", "把…看作"],
    "opportunity": ["机会", "机遇", "时机"],
    "advantage": ["优势", "优点", "好处", "有利条件"],
    "benefit": ["好处", "益处", "利益", "受益", "有益于"],
    "experience": ["经验", "经历", "体验"],
    "protect": ["保护", "防护", "保卫"],
    "prevent": ["阻止", "预防", "防止"],
    "encourage": ["鼓励", "激励", "促进"],
    "realize": ["意识到", "实现", "领悟", "认识到"],
    "understand": ["理解", "明白", "懂得", "了解"],
    "communicate": ["交流", "沟通", "传达"],
    "appreciate": ["感激", "欣赏", "感谢", "理解"],
    "available": ["可用的", "有空的", "可获得的", "可利用的"],
    "convenient": ["方便的", "便利的", "便捷的"],
    "necessary": ["必要的", "必需的", "必然的"],
    "difficult": ["困难的", "难的", "艰难的"],
    "popular": ["受欢迎的", "流行的", "大众的", "普及的"],
    "common": ["常见的", "共同的", "普通的", "普遍的"],
    "traditional": ["传统的", "惯例的"],
    "responsibility": ["责任", "职责", "义务"],
    "solution": ["解决办法", "解决方案", "答案", "解答"],
    "challenge": ["挑战", "考验", "质疑"],
    "support": ["支持", "支撑", "供养", "拥护"],
    "influence": ["影响", "影响力", "作用"],
    "effect": ["影响", "效果", "作用", "结果"],
    "affect": ["影响", "打动", "感染"],
    "result": ["结果", "导致", "后果", "成绩"],
    "reason": ["原因", "理由", "道理"],
    "purpose": ["目的", "意图", "目标"],
    "attitude": ["态度", "看法", "姿势"],
    "opinion": ["看法", "意见", "观点"],
    "evidence": ["证据", "证明", "迹象"],
    "information": ["信息", "资料", "消息"],
    "technology": ["技术", "科技", "工艺"],
    "education": ["教育", "培养", "教学"],
    "culture": ["文化", "文明", "修养"],
    "research": ["研究", "调查", "探索"],
    "experiment": ["实验", "试验"],
    "situation": ["情况", "形势", "处境", "状况"],
    "condition": ["条件", "状况", "状态", "环境"],
    "relationship": ["关系", "联系", "关联"],
    "attention": ["注意力", "关注", "留心", "注意"],
    "focus": ["集中", "焦点", "聚焦", "关注"],
    "depend": ["依赖", "取决于", "依靠"],
    "rely": ["依靠", "依赖", "信赖"],
    "avoid": ["避免", "避开", "躲避"],
    "achieve": ["实现", "达到", "取得", "完成"],
    "succeed": ["成功", "接替", "继承"],
    "progress": ["进步", "进展", "前进"],
    "accept": ["接受", "认可", "同意"],
    "receive": ["收到", "接到", "受到"],
    "recommend": ["推荐", "建议", "劝告"],
    "participate": ["参与", "参加"],
    "attend": ["出席", "参加", "照料"],
    "organize": ["组织", "安排", "筹备"],
    "continue": ["继续", "持续", "延续"],
    "prepare": ["准备", "筹备", "预备"],
    "believe": ["相信", "认为", "信任"],
}

# Curated UK/US spelling variants (exact dictionary variants only)
SPELLING_VARIANTS = {
    "organize": ["organise"],
    "realize": ["realise"],
    "recognize": ["recognise"],
    "apologize": ["apologise"],
    "criticize": ["criticise"],
    "emphasize": ["emphasise"],
    "memorize": ["memorise"],
    "summarize": ["summarise"],
    "analyze": ["analyse"],
    "color": ["colour"],
    "favor": ["favour"],
    "favorite": ["favourite"],
    "honor": ["honour"],
    "humor": ["humour"],
    "labor": ["labour"],
    "neighbor": ["neighbour"],
    "behavior": ["behaviour"],
    "center": ["centre"],
    "theater": ["theatre"],
    "meter": ["metre"],
    "fiber": ["fibre"],
    "defense": ["defence"],
    "offense": ["offence"],
    "license": ["licence"],
    "practice": ["practise"],
    "travel": ["travel"],
    "traveled": ["travelled"],
    "program": ["programme"],
    "catalog": ["catalogue"],
    "dialog": ["dialogue"],
    "gray": ["grey"],
    "check": ["cheque"],
    "tire": ["tyre"],
    "fulfill": ["fulfil"],
    "skillful": ["skilful"],
    "enroll": ["enrol"],
    "judgment": ["judgement"],
    "aging": ["ageing"],
    "canceled": ["cancelled"],
    "modeling": ["modelling"],
    "jewelry": ["jewellery"],
    "pajamas": ["pyjamas"],
    "mom": ["mum"],
    "math": ["maths"],
}


def build_accepted_answers(word: str, meanings: str) -> list[str]:
    parts = re.split(r"[，,；;、/]", meanings)
    answers: list[str] = []

    def add(item: str):
        s = item.strip()
        if s and s not in answers:
            answers.append(s)

    add(meanings.strip())
    for p in parts:
        p = p.strip()
        if not p:
            continue
        add(p)
        # Remove parenthetical explanations like （名词）, （可数）
        no_paren = re.sub(r"[（(][^）)]*[）)]", "", p).strip()
        if no_paren and no_paren != p:
            add(no_paren)
        # Strip leading/trailing ellipsis variations like 当…时 -> keep exact, also clean
        # Safe suffix variants for single-phrase adjectives/adverbs
        base = no_paren or p
        if len(base) >= 2 and base.endswith(("的", "地")):
            stem = base[:-1]
            if len(stem) >= 2 or (len(stem) == 1 and stem not in ("不", "无", "非", "未")):
                add(stem)
        # If ending in "着"/"了" rarely, leave intact

    for syn in CURATED_ZH_SYNONYMS.get(word.lower(), []):
        add(syn)

    return answers


def infer_pos_from_meaning(meanings: str) -> str | None:
    if "（名词）" in meanings:
        return "n."
    if "（动词）" in meanings:
        return "v."
    if "（形容词）" in meanings:
        return "adj."
    if "（副词）" in meanings:
        return "adv."
    if "（宾格）" in meanings:
        return "pron."
    return None


def get_level_and_group(idx: int) -> tuple[str, str, int]:
    for lvl, (start, end) in RANGES.items():
        if start <= idx < end:
            sub_group = (idx - start) // 25 + 1
            return lvl, f"{lvl}{sub_group:02d}", (idx // 25) + 1
    raise ValueError(f"Index out of range: {idx}")


def extract_docx_extras(docx_path: Path):
    with zipfile.ZipFile(docx_path) as z:
        xml_bytes = z.read("word/document.xml")
    root = ET.fromstring(xml_bytes)
    ns = {"w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main"}
    tables = root.findall(".//w:tbl", ns)

    docx_words = []
    phrases_map: dict[str, list[str]] = {}
    usage_map: dict[str, dict[str, str]] = {}

    for tbl in tables:
        rows = tbl.findall(".//w:tr", ns)
        if not rows:
            continue
        header = ["".join(c.itertext()).strip() for c in rows[0].findall(".//w:tc", ns)]
        if header[:4] == ["单词", "美式音标", "中文近似音", "常用义"]:
            for r in rows[1:]:
                cells = ["".join(c.itertext()).strip() for c in r.findall(".//w:tc", ns)]
                if len(cells) >= 10:
                    docx_words.append(cells[:10])
        elif header[:1] == ["核心动词"]:
            for r in rows[1:]:
                cells = ["".join(c.itertext()).strip() for c in r.findall(".//w:tc", ns)]
                if len(cells) >= 3:
                    w = cells[0].lower().strip()
                    items = []
                    for col in cells[1:3]:
                        for seg in col.split("/"):
                            seg = seg.strip()
                            if seg:
                                items.append(seg)
                    phrases_map[w] = items
        elif header[:1] == ["容易混淆的词"]:
            for r in rows[1:]:
                cells = ["".join(c.itertext()).strip() for c in r.findall(".//w:tc", ns)]
                if len(cells) >= 3:
                    pair_words = [x.strip().lower() for x in cells[0].split("/")]
                    note = cells[1].strip()
                    ex = cells[2].strip()
                    for pw in pair_words:
                        if " " not in pw:
                            usage_map[pw] = {
                                "usage_note": f"辨析（{cells[0]}）：{note}",
                                "example_sentence": ex,
                            }

    return docx_words, phrases_map, usage_map


def main():
    if not HTML_PATH.exists():
        print(f"ERROR: Missing HTML file: {HTML_PATH}", file=sys.stderr)
        sys.exit(1)
    if not DOCX_PATH.exists():
        print(f"ERROR: Missing DOCX file: {DOCX_PATH}", file=sys.stderr)
        sys.exit(1)

    html = HTML_PATH.read_text(encoding="utf-8")
    dec = json.JSONDecoder()
    d_start = html.index("const D=") + len("const D=")
    D, d_end = dec.raw_decode(html, d_start)
    t_start = html.index(",T=", d_end) + len(",T=")
    T, _ = dec.raw_decode(html, t_start)

    docx_words, phrases_map, usage_map = extract_docx_extras(DOCX_PATH)

    # Cross-check assertions
    assert len(D) == 3000, f"Expected 3000 words in HTML, got {len(D)}"
    assert len(T) == 120, f"Expected 120 group titles, got {len(T)}"
    assert len(docx_words) == 3000, f"Expected 3000 words in DOCX, got {len(docx_words)}"

    seen = set()
    level_counts = {"A": 0, "B": 0, "C": 0, "G": 0}
    records = []

    for i, (hw, dw) in enumerate(zip(D, docx_words)):
        word, phonetic, zh_pron, meanings, years, sections, forms = hw
        dw_w, dw_ipa, dw_sy, dw_zh, dw_tot, dw_21, dw_22, dw_23, dw_24, dw_25 = dw

        # Exact cross-check HTML vs DOCX
        assert word == dw_w, f"Word mismatch at {i}: {word} vs {dw_w}"
        assert phonetic == dw_ipa.strip("/"), f"IPA mismatch at {i}: {phonetic} vs {dw_ipa}"
        assert zh_pron == dw_sy, f"Homophonic mismatch at {i}: {zh_pron} vs {dw_sy}"
        assert meanings == dw_zh, f"Meaning mismatch at {i}: {meanings} vs {dw_zh}"
        assert years == [int(dw_21), int(dw_22), int(dw_23), int(dw_24), int(dw_25)], f"Years mismatch at {i}"

        total_freq = sum(years)
        assert total_freq == int(dw_tot), f"Total mismatch at {i}"
        assert total_freq == sum(sections), f"Section sum mismatch at {i}"
        assert total_freq == sum(forms.values()), f"Word forms sum mismatch at {i}"
        assert all(v >= 0 for v in years + sections), f"Negative frequency at {i}"
        assert phonetic and meanings and zh_pron, f"Missing core fields at {i}"

        w_lower = word.lower()
        assert w_lower not in seen, f"Duplicate word: {word}"
        seen.add(w_lower)

        level, group_code, group_num = get_level_and_group(i)
        level_counts[level] += 1
        year_count = sum(1 for y in years if y > 0)

        phrases = phrases_map.get(w_lower, [])
        usage_info = usage_map.get(w_lower, {})
        has_curated_syns = w_lower in CURATED_ZH_SYNONYMS

        records.append({
            "id": i + 1,
            "word": word,
            "phonetic": phonetic,
            "chinese_pronunciation": zh_pron,
            "meanings": meanings,
            "accepted_answers": build_accepted_answers(word, meanings),
            "spelling_variants": SPELLING_VARIANTS.get(w_lower, []),
            "part_of_speech": infer_pos_from_meaning(meanings),
            "frequency_2021": years[0],
            "frequency_2022": years[1],
            "frequency_2023": years[2],
            "frequency_2024": years[3],
            "frequency_2025": years[4],
            "total_frequency": total_freq,
            "year_count": year_count,
            "original_level": level,
            "original_group": group_code,
            "group_number": group_num,
            "group_title": T[group_num - 1],
            "single_choice_frequency": sections[0],
            "reading_frequency": sections[1],
            "cloze_frequency": sections[2],
            "word_forms": forms,
            "phrases": phrases,
            "example_sentence": usage_info.get("example_sentence"),
            "example_translation": None,
            "usage_note": usage_info.get("usage_note"),
            "audio_url": None,
            "data_source": {
                "core": "original_html_docx",
                "phrases": "original_docx" if phrases else "none",
                "example": "original_docx" if usage_info.get("example_sentence") else "none",
                "accepted_answers": "derived_and_curated" if has_curated_syns else "derived_from_original",
            },
        })

    assert level_counts == {"A": 300, "B": 975, "C": 1500, "G": 225}, f"Level counts wrong: {level_counts}"

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(json.dumps(records, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"SUCCESS: Extracted and cross-verified {len(records)} words -> {OUT_PATH}")
    print(f"Level counts: {level_counts}")
    print(f"With DOCX phrases: {sum(1 for r in records if r['phrases'])}, With DOCX examples: {sum(1 for r in records if r['example_sentence'])}")


if __name__ == "__main__":
    main()
