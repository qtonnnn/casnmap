import { describe, expect, it } from "vitest";
import {
  classifyCompetition,
  extractJenjangList,
  normalizeAndGeocodeFormation,
  normalizePendidikanList,
} from "@/lib/ingestion/normalizer";

describe("SSCASN normalizer & competition classifier", () => {
  it("classifies competition tiers accurately across all thresholds", () => {
    expect(classifyCompetition(null, 5)).toEqual({
      ratio: null,
      tier: "belum_tersedia",
    });
    expect(classifyCompetition(12, 4)).toEqual({
      ratio: 3,
      tier: "sepi",
    });
    expect(classifyCompetition(50, 5)).toEqual({
      ratio: 10,
      tier: "sedang",
    });
    expect(classifyCompetition(125, 5)).toEqual({
      ratio: 25,
      tier: "ketat",
    });
    expect(classifyCompetition(600, 10)).toEqual({
      ratio: 60,
      tier: "sangat_ketat",
    });
  });

  it("normalizes mixed education strings and extracts standard jenjang", () => {
    const list = normalizePendidikanList(
      "S1 Teknik Informatika / D4 Rekayasa Perangkat Lunak / Profesi Ners"
    );
    expect(list).toEqual([
      "S-1 Teknik Informatika",
      "D-IV Rekayasa Perangkat Lunak",
      "Profesi Ners",
    ]);

    const jenjang = extractJenjangList(list);
    expect(jenjang).toEqual(expect.arrayContaining(["S-1", "D-IV", "Profesi"]));
  });

  it("normalizes alternative SSCASN field aliases cleanly", async () => {
    const rec = await normalizeAndGeocodeFormation(
      {
        id: "alt-999",
        nama_instansi: "Pemerintah Kota Surabaya",
        nama_jabatan: "Ahli Pertama - Pranata Komputer",
        jenis_pengadaan: "CPNS",
        nama_jenis_formasi: "Cumlaude",
        lokasi_penempatan: "DINAS KOMUNIKASI DAN INFORMATIKA KOTA SURABAYA",
        kualifikasi_pendidikan: "S1 Ilmu Komputer / S1 Sistem Informasi",
        jml_formasi: "4",
        jumlah_ms: "12",
        gaji_min: "7500000",
        gaji_max: "10500000",
      },
      "import_file"
    );

    expect(rec.formasi_id).toBe("alt-999");
    expect(rec.ins_nm).toBe("Pemerintah Kota Surabaya");
    expect(rec.jenis_formasi_nm).toBe("CUMLAUDE");
    expect(rec.jumlah_formasi).toBe(4);
    expect(rec.jumlah_pelamar).toBe(12);
    expect(rec.rasio_persaingan).toBe(3);
    expect(rec.tingkat_persaingan).toBe("sepi");
    expect(rec.kabkota_nm).toBe("Kota Surabaya");
    expect(rec.provinsi_nm).toBe("Jawa Timur");
    expect(rec.lat).not.toBeNull();
  });

  it("parses Indonesian thousands separators in numeric import fields", async () => {
    const rec = await normalizeAndGeocodeFormation(
      {
        id: "loc-001",
        nama_instansi: "Pemerintah Kota Surabaya",
        nama_jabatan: "Perawat Terampil",
        jenis_pengadaan: "CPNS",
        jenis_formasi: "UMUM",
        lokasi_formasi: "RSUD Dr. Soetomo Surabaya",
        nama_pendidikan: "D-III Keperawatan",
        jumlah_formasi: "1.000",
        jumlah_pelamar: "5.000",
        gaji_min: "5.000",
        gaji_max: "Rp 7.500.000,00",
        lat: "-6.917",
        lng: "107.619",
        geo_precision: "exact_unit",
      },
      "import_file"
    );

    expect(rec.jumlah_formasi).toBe(1000);
    expect(rec.jumlah_pelamar).toBe(5000);
    expect(rec.gaji_min).toBe(5000);
    expect(rec.gaji_max).toBe(7500000);
    expect(rec.lat).toBe(-6.917);
    expect(rec.lng).toBe(107.619);
  });

  it("normalizes official 2026 api-rekrutmen.bkn.go.id payload schema including usia, STR, and kampus landmark", async () => {
    const rec = await normalizeAndGeocodeFormation(
      {
        id: "uuid-2026-itb",
        event_id: "01a1f6d0-b9de-7098-8ffc-ea929f5ad285",
        nama_event: "Seleksi CASN Nasional 2026",
        instansi: "Kementerian Pendidikan Tinggi, Sains, dan Teknologi",
        jenis_pengadaan: "CPNS",
        jenis_formasi: "UMUM",
        nama_jabatan: "Perekam Medis Terampil",
        lokasi_formasi: "5375 | Institut Teknologi Bandung | UPT Layanan Kesehatan | Bidang Pelayanan",
        nama_pendidikan: "D-III REKAM MEDIS | D-III ILMU REKAM MEDIS",
        group_pendidikan: "Diploma III",
        jumlah: 1,
        usia_min: 18,
        usia_max: 35,
        penghasilan_min: 5242880,
        penghasilan_max: 6553600,
        is_butuh_str: "1",
        is_disabilitas: null,
        jobdesc: "Melaksanakan kegiatan teknis pengelolaan rekam medis.",
        persyaratan: [
          {
            id: "req-1",
            nama: "<b>Transkrip nilai asli</b> (bukan hasil legalisir)",
            mandatory: 1,
          },
        ],
      },
      "sscasn_api"
    );

    expect(rec.tahun).toBe(2026);
    expect(rec.nama_event).toBe("Seleksi CASN Nasional 2026");
    expect(rec.usia_min).toBe(18);
    expect(rec.usia_max).toBe(35);
    expect(rec.is_butuh_str).toBe(true);
    expect(rec.gaji_min).toBe(5242880);
    expect(rec.gaji_max).toBe(6553600);
    expect(rec.pendidikan).toEqual(["D-III REKAM MEDIS", "D-III ILMU REKAM MEDIS"]);
    expect(rec.persyaratan[0]).toBe("Transkrip nilai asli (bukan hasil legalisir)");
    expect(rec.persyaratan.some((p) => p.includes("STR"))).toBe(true);
    expect(rec.geo_precision).toBe("exact_unit");
    expect(rec.kabkota_nm).toBe("Kota Bandung");
    expect(rec.provinsi_nm).toBe("Jawa Barat");
  });
});
