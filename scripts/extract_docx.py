#!/usr/bin/env python3
"""
Ekstraktor dokumen .docx (RPM Informatika Kurikulum Merdeka / Pembelajaran Mendalam)
menjadi JSON terstruktur untuk Modul Digital Responsif.
"""

import argparse
import json
import re
import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path

NS = {"w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main"}
W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"

ALLOWED_IDENTITY_KEYS = (
    "mata pelajaran",
    "fase",
    "kelas",
    "semester",
    "media",
)

HIDDEN_RPM_ID_KEYS = (
    "satuan pendidikan",
    "guru",
    "kepala sekolah",
    "nip",
)

HIDDEN_LKPD_ID_KEYS = (
    "nama",
    "anggota kelompok",
    "kelompok",
)

KEEP_UPPER = {
    "PROTA", "PROMES", "ATP", "APE", "RPM", "LKPD", "KKTP", "JP", "SAS", "ASAJ",
    "PID", "GUI", "LAN", "CCTV", "LD", "BK", "TP", "KBM", "TIK", "IT",
    "SD", "SMP", "SMA", "OSIS", "WI-FI", "USB", "CPU", "RAM", "ROM",
    "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X",
}

CODE_PATTERN = re.compile(
    r"^(?:\d+[A-J]|[IVX]+[A-E]|(?:LKPD|RPM)-\d+)$",
    re.IGNORECASE,
)

LOWER_WORDS = {
    "dan", "di", "ke", "dari", "untuk", "yang", "pada", "serta", "dengan",
    "atau", "dalam", "oleh", "sebagai", "terhadap", "tentang", "antar",
}


def smart_title_case(text):
    """Ubah teks ALL CAPS menjadi tulisan normal Title Case sambil menjaga akronim."""
    if not text:
        return ""
    letters = [c for c in text if c.isalpha()]
    if not letters:
        return text
    # Hanya konversi jika mayoritas huruf kapital (ALL CAPS)
    upper_ratio = sum(1 for c in letters if c.isupper()) / len(letters)
    if upper_ratio < 0.7:
        return text

    def convert_piece(piece, is_first):
        pu = piece.upper()
        if pu in KEEP_UPPER or CODE_PATTERN.match(pu):
            return pu
        if piece.isdigit():
            return piece
        low = piece.lower()
        if not is_first and low in LOWER_WORDS:
            return low
        return low.capitalize()

    def convert_token(token, is_first):
        m = re.match(r"^([^A-Za-z0-9]*)([A-Za-z0-9–/-]+)([^A-Za-z0-9]*)$", token)
        if not m:
            return token
        prefix, core, suffix = m.groups()
        core_up = core.upper()
        if core_up in KEEP_UPPER or CODE_PATTERN.match(core_up):
            return f"{prefix}{core_up}{suffix}"

        # Tangani pemisah '/', '–', atau '-'
        parts = re.split(r"([/–-])", core)
        if len(parts) > 1:
            out_parts = []
            for idx, p in enumerate(parts):
                if p in ("/", "–", "-"):
                    out_parts.append(p)
                elif p:
                    out_parts.append(convert_piece(p, is_first or idx > 0))
            return f"{prefix}{''.join(out_parts)}{suffix}"

        return f"{prefix}{convert_piece(core, is_first)}{suffix}"

    words = text.split(" ")
    out = []
    next_is_first = True
    for w in words:
        if w in ("|", "—", "–", "-", ":", "&", "/"):
            out.append(w)
            next_is_first = True
            continue
        out.append(convert_token(w, next_is_first))
        next_is_first = w.endswith((":", ".", "|", "—"))
    return " ".join(out)


def get_paragraph_text(p):
    parts = []
    for node in p.iter():
        tag = node.tag
        if tag == f"{W}t" and node.text:
            parts.append(node.text)
        elif tag == f"{W}br":
            parts.append("\n")
        elif tag == f"{W}tab":
            parts.append(" ")
    return "".join(parts).strip()


def get_paragraph_style(p):
    p_style = p.find(".//w:pStyle", NS)
    if p_style is not None:
        return p_style.attrib.get(f"{W}val", "")
    return ""


def is_dotted_line(text):
    cleaned = text.replace(" ", "")
    return len(cleaned) >= 15 and set(cleaned) <= {".", "_", "…"}


def clean_activity_text(text):
    if not text:
        return ""
    cleaned = re.sub(r"\s*\(Aktivitas(?:[^()]|\([^()]*\))*\)", "", text, flags=re.IGNORECASE)
    cleaned = re.sub(r"\s*\|\s*Aktivitas.*$", "", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(
        r"\s*[—–-]\s*UPT\s+SMP\s*(?:Negeri|N)?\s*3\s*Mattirobulu(?:,\s*Kabupaten\s+Pinrang)?",
        "",
        cleaned,
        flags=re.IGNORECASE,
    )
    while cleaned.count(")") > cleaned.count("(") and cleaned.endswith(")"):
        cleaned = cleaned[:-1].rstrip()
    return re.sub(r"\s+", " ", cleaned).strip()


def strip_date_from_text(text):
    if not text:
        return ""
    cleaned = re.sub(r"\s*/\s*(?:Senin|Selasa|Rabu|Kamis|Jumat|Sabtu|Minggu).*$", "", text, flags=re.IGNORECASE)
    cleaned = re.sub(r"\s*\((?:Senin|Selasa|Rabu|Kamis|Jumat|Sabtu|Minggu)[^)]*\)", "", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\s*\|\s*(?:Senin|Selasa|Rabu|Kamis|Jumat|Sabtu|Minggu).*$", "", cleaned, flags=re.IGNORECASE)
    return re.sub(r"\s+", " ", cleaned).strip()


def drop_table_columns(tbl_block, col_names_to_drop):
    headers = tbl_block.get("headers", [])
    drop_set = {c.lower() for c in col_names_to_drop}
    keep_idx = [i for i, h in enumerate(headers) if h.strip().lower() not in drop_set]
    if len(keep_idx) == len(headers):
        return tbl_block
    new_headers = [headers[i] for i in keep_idx]
    new_rows = [[r[i] for i in keep_idx if i < len(r)] for r in tbl_block.get("rows", [])]
    return {**tbl_block, "headers": new_headers, "rows": new_rows}


def is_allowed_identity_key(label):
    low = label.lower()
    return any(k in low for k in ALLOWED_IDENTITY_KEYS)


def parse_table(tbl):
    rows = []
    for tr in tbl.findall("w:tr", NS):
        row = []
        for tc in tr.findall("w:tc", NS):
            cell_paras = []
            for p in tc.findall("w:p", NS):
                t = get_paragraph_text(p)
                if t:
                    cell_paras.append(t)
            row.append("\n".join(cell_paras))
        if any(c.strip() for c in row):
            rows.append(row)

    if not rows:
        return None

    col_count = max(len(r) for r in rows)
    rows = [r + [""] * (col_count - len(r)) for r in rows]

    flat_text = " ".join(" ".join(r) for r in rows).lower()
    if len(rows) == 1 and col_count == 2 and (
        "mengetahui" in flat_text
        or "kepala sekolah" in flat_text
        or "guru mata pelajaran" in flat_text
        or "nip." in flat_text
    ):
        return None

    if col_count == 2:
        return {"type": "kv_table", "headers": rows[0], "rows": rows[1:]}

    return {"type": "data_table", "headers": rows[0], "rows": rows[1:]}


def classify_paragraph(text, style):
    if style == "Heading2":
        return {"type": "h2", "text": smart_title_case(text)}
    if style == "Heading3":
        return {"type": "h3", "text": smart_title_case(text)}

    if is_dotted_line(text):
        return {"type": "write_line"}

    m_phase = re.match(r"^(Tahap\s+\d+\s*:\s*[^()]+?)(\s*\([^)]+\))?$", text)
    if m_phase:
        return {
            "type": "phase",
            "title": m_phase.group(1).strip(),
            "meta": (m_phase.group(2) or "").strip(" ()"),
        }

    if text.startswith("- ") or text.startswith("• "):
        content = text[2:].strip()
        m_lbl = re.match(r"^([^:]{2,55}):\s+(.+)$", content)
        if m_lbl:
            return {"type": "bullet", "label": m_lbl.group(1).strip(), "text": m_lbl.group(2).strip()}
        return {"type": "bullet", "label": "", "text": content}

    m_num = re.match(r"^(\d+)\.\s+(.+)$", text)
    if m_num:
        body = m_num.group(2).strip()
        m_dot = re.match(r"^(.+?):\s*\.{10,}\s*$", body)
        if m_dot:
            return {"type": "prompt_line", "num": m_num.group(1), "text": m_dot.group(1).strip()}
        return {"type": "numbered", "num": m_num.group(1), "text": body}

    m_kv = re.match(
        r"^((?:Satuan Pendidikan|Mata Pelajaran|Fase\s*/\s*Kelas|Semester\s*/\s*Tahun Pelajaran|Alokasi Waktu|Hari Mengajar|Media Interaktif Utama|Guru Pengampu|Kepala Sekolah|Capaian Pembelajaran|Tujuan Pembelajaran|Pemahaman Bermakna|Tindak Lanjut Remedial[^:]*|Tindak Lanjut Pengayaan[^:]*|Mulai Semester[^:]*|Tantangan Kontekstual[^:]*|Jawaban\s*/\s*Hasil Kerja))\s*:\s*(.*)$",
        text,
        re.IGNORECASE,
    )
    if m_kv:
        label = m_kv.group(1).strip()
        val = m_kv.group(2).strip()
        if label.lower().startswith("jawaban"):
            return {"type": "answer_label", "text": label}
        return {"type": "kv", "label": label, "text": val}

    if text.lower() in ("jawaban / hasil kerja:", "jawaban:", "hasil kerja:"):
        return {"type": "answer_label", "text": text.rstrip(":")}

    return {"type": "paragraph", "text": text}


def compress_blocks(raw_blocks):
    out = []
    for blk in raw_blocks:
        if blk is None:
            continue
        t = blk["type"]
        if t == "write_line":
            if out and out[-1]["type"] == "write_area":
                out[-1]["lines"] += 1
            else:
                out.append({"type": "write_area", "lines": 1})
        elif t == "bullet":
            if out and out[-1]["type"] == "bullet_list":
                out[-1]["items"].append({"label": blk["label"], "text": blk["text"]})
            else:
                out.append({"type": "bullet_list", "items": [{"label": blk["label"], "text": blk["text"]}]})
        elif t == "numbered":
            if out and out[-1]["type"] == "numbered_list":
                out[-1]["items"].append({"num": blk["num"], "text": blk["text"]})
            else:
                out.append({"type": "numbered_list", "items": [{"num": blk["num"], "text": blk["text"]}]})
        else:
            out.append(blk)
    return out


def filter_admin_blocks(blocks, doc_id):
    filtered = []
    for b in blocks:
        bt = b["type"]
        if bt == "kv":
            low = b["label"].lower()
            if any(x in low for x in ("satuan pendidikan", "guru", "kepala sekolah", "hari mengajar", "alokasi waktu", "mulai semester")):
                continue
        if bt == "paragraph":
            low_txt = b["text"].lower()
            if "nama guru" in low_txt or "nip" in low_txt:
                continue
        if bt == "data_table":
            # PROMES: hapus kolom Tanggal (minggu ditampilkan dekat bulan)
            if doc_id == "promes":
                b = drop_table_columns(b, ["tanggal"])
            # Agenda Mengajar: pertahankan kolom Tanggal, hanya hapus Paraf
            if doc_id == "agenda-mengajar":
                b = drop_table_columns(b, ["paraf"])
            if doc_id == "atp":
                new_rows = []
                for r in b["rows"]:
                    new_rows.append([clean_activity_text(c) if i == 2 else c for i, c in enumerate(r)])
                b = {**b, "rows": new_rows}
        filtered.append(b)

    # Susun ulang Peta Kendali & KKTP: Peta Kendali di ATAS, KKTP & tabelnya di BAWAH
    if doc_id == "peta-kendali-kktp":
        split_idx = None
        for i, b in enumerate(filtered):
            if b["type"] == "h2" and "peta kendali" in b["text"].lower():
                split_idx = i
                break
        if split_idx is not None and split_idx > 0:
            kktp_part = filtered[:split_idx]
            peta_part = filtered[split_idx:]
            filtered = (
                peta_part
                + [{"type": "h2", "text": "Kriteria Ketercapaian Tujuan Pembelajaran (KKTP)"}]
                + kktp_part
            )

    return filtered


def restore_full_topics_in_admin(admin_docs, meetings_by_num):
    """Lengkapi nama materi yang terpotong '...' di PROMES dan Peta Kendali dari judul penuh RPM."""
    for doc in admin_docs:
        if doc["id"] not in ("promes", "peta-kendali-kktp"):
            continue
        for b in doc["blocks"]:
            if b["type"] != "data_table":
                continue
            headers_low = [h.strip().lower() for h in b.get("headers", [])]
            topic_col = next((i for i, h in enumerate(headers_low) if "topik" in h or "agenda" in h), None)
            if topic_col is None:
                continue
            new_rows = []
            for r in b["rows"]:
                row_copy = list(r)
                first_cell = (row_copy[0] or "").strip()
                m = re.match(r"^(?:P|RPM-)(\d{1,2})\b", first_cell, re.IGNORECASE)
                if m:
                    num = int(m.group(1))
                    if num in meetings_by_num and row_copy[topic_col].strip().endswith("..."):
                        row_copy[topic_col] = meetings_by_num[num]
                new_rows.append(row_copy)
            b["rows"] = new_rows


def filter_rpm_blocks(blocks):
    out = []
    first_kv_done = False
    for b in blocks:
        if b["type"] == "kv_table" and not first_kv_done:
            first_kv_done = True
            new_rows = []
            for k, v in b["rows"]:
                kl = k.lower()
                if any(h in kl for h in HIDDEN_RPM_ID_KEYS):
                    continue
                if "tanggal" in kl or "pertemuan" in kl:
                    k = "Pertemuan"
                    v = strip_date_from_text(v)
                elif "topik" in kl or "aktivitas" in kl:
                    k = "Topik Pembelajaran"
                    v = clean_activity_text(v)
                new_rows.append([k, v])
            out.append({**b, "rows": new_rows})
        else:
            out.append(b)
    return out


def filter_lkpd_blocks(blocks):
    out = []
    first_kv_done = False
    for b in blocks:
        if b["type"] == "kv_table" and not first_kv_done:
            first_kv_done = True
            new_rows = []
            for k, v in b["rows"]:
                kl = k.lower()
                if any(h in kl for h in HIDDEN_LKPD_ID_KEYS):
                    continue
                v = clean_activity_text(strip_date_from_text(v))
                if "tanggal" in kl:
                    k = "Kode / Pertemuan"
                elif "elemen" in kl:
                    k = "Elemen"
                new_rows.append([k, v])
            headers = [b["headers"][0], "Keterangan"] if len(b["headers"]) == 2 else b["headers"]
            out.append({**b, "headers": headers, "rows": new_rows})
        else:
            out.append(b)
    return out


def slugify(text):
    s = text.lower()
    s = re.sub(r"[^a-z0-9]+", "-", s).strip("-")
    return s[:60]


def make_short_admin_title(title):
    t = title.upper()
    if "PROTA" in t:
        return "PROTA"
    if "PROMES" in t:
        return "PROMES"
    if "ALUR TUJUAN" in t or "ATP" in t:
        return "ATP"
    if "JADWAL MENGAJAR" in t:
        return "Jadwal Mengajar"
    if "AGENDA MENGAJAR" in t:
        return "Agenda Mengajar"
    if "ANALISIS PEKAN" in t or "APE" in t:
        return "Analisis Pekan Efektif"
    if "PETA KENDALI" in t:
        return "Peta Kendali & KKTP"
    return smart_title_case(title)


def extract_blocks_plain_text(blocks):
    parts = []
    for b in blocks:
        t = b["type"]
        if t in ("h2", "h3", "paragraph", "prompt_line", "answer_label"):
            parts.append(b.get("text", ""))
        elif t == "phase":
            parts.append(b.get("title", "") + " " + b.get("meta", ""))
        elif t == "kv":
            parts.append(b.get("label", "") + " " + b.get("text", ""))
        elif t in ("bullet_list", "numbered_list"):
            for it in b["items"]:
                parts.append((it.get("label", "") + " " + it.get("text", "")).strip())
        elif t in ("kv_table", "data_table"):
            parts.append(" ".join(b.get("headers", [])))
            for r in b.get("rows", []):
                parts.append(" ".join(r))
    return re.sub(r"\s+", " ", " ".join(parts)).strip()


def extract_docx(docx_path, kelas_num):
    with zipfile.ZipFile(docx_path) as z:
        xml_bytes = z.read("word/document.xml")

    root = ET.fromstring(xml_bytes)
    body = root.find("w:body", NS)

    raw_sections = []
    current = None

    for child in body:
        tag = child.tag.split("}")[-1]
        if tag == "p":
            style = get_paragraph_style(child)
            text = get_paragraph_text(child)
            if not text:
                continue
            if style == "Heading1":
                if current is not None:
                    raw_sections.append(current)
                current = {"title": text, "subtitle": "", "raw_blocks": []}
            elif current is not None:
                if not current["subtitle"] and not current["raw_blocks"] and style == "":
                    current["subtitle"] = text
                else:
                    current["raw_blocks"].append(classify_paragraph(text, style))
        elif tag == "tbl":
            if current is not None:
                tbl_obj = parse_table(child)
                if tbl_obj:
                    current["raw_blocks"].append(tbl_obj)

    if current is not None:
        raw_sections.append(current)

    admin_docs = []
    meetings_map = {}
    identity = {}

    for sec in raw_sections:
        title = sec["title"]
        subtitle = sec["subtitle"]
        blocks = compress_blocks(sec["raw_blocks"])

        if "PROTA" in title.upper():
            for b in blocks:
                if b["type"] == "kv" and is_allowed_identity_key(b["label"]):
                    identity[b["label"]] = b["text"]

        m_rpm = re.search(r"PERTEMUAN\s+KE-(\d+)", title, re.IGNORECASE)
        m_lkpd = re.search(r"LKPD-(\d+)", title, re.IGNORECASE)

        if m_rpm:
            num = int(m_rpm.group(1))
            entry = meetings_map.setdefault(num, {"number": num, "rpm": None, "lkpd": None})

            meta = {"topic": "", "bab": "", "elemen": "", "jp": "3 JP", "moda": ""}
            if "|" in subtitle:
                meta["bab"] = smart_title_case(subtitle.split("|", 1)[1].strip())
            for b in blocks:
                if b["type"] == "kv_table":
                    for k, v in b["rows"]:
                        kl = k.lower()
                        if "topik" in kl or "materi" in kl:
                            if not meta["topic"]:
                                meta["topic"] = clean_activity_text(v)
                        elif "elemen" in kl:
                            meta["elemen"] = v
                        elif "alokasi" in kl:
                            meta["jp"] = v
                        elif "moda" in kl or "media" in kl:
                            meta["moda"] = v
                    break

            clean_rpm_blocks = filter_rpm_blocks(blocks)
            entry["meta"] = meta
            entry["rpm"] = {
                "title": smart_title_case(title),
                "subtitle": smart_title_case(subtitle),
                "blocks": clean_rpm_blocks,
            }
        elif m_lkpd:
            num = int(m_lkpd.group(1))
            entry = meetings_map.setdefault(num, {"number": num, "rpm": None, "lkpd": None})
            clean_lkpd_blocks = filter_lkpd_blocks(blocks)
            entry["lkpd"] = {
                "code": f"LKPD-{num:02d}",
                "title": smart_title_case(title),
                "subtitle": smart_title_case(strip_date_from_text(subtitle)),
                "blocks": clean_lkpd_blocks,
            }
        else:
            doc_id = slugify(make_short_admin_title(title))
            clean_admin_blocks = filter_admin_blocks(blocks, doc_id)
            admin_docs.append({
                "id": doc_id,
                "shortTitle": make_short_admin_title(title),
                "title": smart_title_case(title),
                "subtitle": smart_title_case(subtitle),
                "blocks": clean_admin_blocks,
                "searchText": extract_blocks_plain_text(clean_admin_blocks)[:4000],
            })

    meetings = []
    meetings_by_num = {}
    for num in sorted(meetings_map.keys()):
        m = meetings_map[num]
        meta = m.get("meta", {})
        topic = meta.get("topic") or f"Pertemuan Ke-{num}"
        meetings_by_num[num] = topic
        rpm_text = extract_blocks_plain_text(m["rpm"]["blocks"]) if m["rpm"] else ""
        lkpd_text = extract_blocks_plain_text(m["lkpd"]["blocks"]) if m["lkpd"] else ""
        meetings.append({
            "id": f"pertemuan-{num:02d}",
            "number": num,
            "code": f"P{num:02d}",
            "lkpdCode": f"LKPD-{num:02d}" if m["lkpd"] else "",
            "topic": topic,
            "bab": meta.get("bab") or "Materi Pembelajaran",
            "date": "",
            "elemen": meta.get("elemen") or "",
            "jp": meta.get("jp") or "3 JP",
            "moda": meta.get("moda") or "",
            "rpm": m["rpm"],
            "lkpd": m["lkpd"],
            "searchText": (rpm_text + " " + lkpd_text)[:6000],
        })

    # Lengkapi judul materi penuh yang terpotong '...' di PROMES & Peta Kendali
    restore_full_topics_in_admin(admin_docs, meetings_by_num)

    chapters = []
    for mt in meetings:
        bab_name = mt["bab"]
        if not chapters or chapters[-1]["title"] != bab_name:
            chapters.append({"title": bab_name, "meetingIds": [mt["id"]]})
        else:
            chapters[-1]["meetingIds"].append(mt["id"])

    return {
        "kelas": str(kelas_num),
        "label": f"Kelas {kelas_num}",
        "semester": "Semester Genap (Semester 2)",
        "tahunPelajaran": "2026/2027",
        "sourceFile": Path(docx_path).name,
        "identity": identity,
        "stats": {
            "adminCount": len(admin_docs),
            "meetingCount": len(meetings),
            "lkpdCount": sum(1 for m in meetings if m["lkpd"]),
            "chapterCount": len(chapters),
        },
        "chapters": chapters,
        "admin": admin_docs,
        "meetings": meetings,
    }


def main():
    parser = argparse.ArgumentParser(description="Ekstrak .docx RPM Informatika ke JSON.")
    parser.add_argument("--input", required=True, help="Path file .docx")
    parser.add_argument("--output", required=True, help="Path file JSON keluaran")
    parser.add_argument("--kelas", required=True, help="Nomor kelas (7, 8, atau 9)")
    args = parser.parse_args()

    data = extract_docx(args.input, args.kelas)
    out_path = Path(args.output)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)

    print(
        f"Berhasil mengekstrak Kelas {args.kelas}: "
        f"{data['stats']['adminCount']} dokumen admin, "
        f"{data['stats']['meetingCount']} pertemuan, "
        f"{data['stats']['lkpdCount']} LKPD -> {out_path}"
    )


if __name__ == "__main__":
    main()
