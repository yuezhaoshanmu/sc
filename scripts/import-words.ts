import "dotenv/config";
import fs from "fs";
import path from "path";
import { createClient } from "@supabase/supabase-js";
import { validateCorpus } from "../src/lib/corpus/validate";
import type { WordRecord } from "../src/lib/types";

const DATA_PATH = path.resolve(process.cwd(), "data/words-3000.json");
const BATCH_SIZE = 200;

async function main() {
  console.log("=== 拾词 (Lexi) · 3000 词词库导入与自动校验工具 ===");

  if (!fs.existsSync(DATA_PATH)) {
    console.error(`错误：未找到词库文件 ${DATA_PATH}。请先运行 npm run corpus:extract`);
    process.exit(1);
  }

  const raw = fs.readFileSync(DATA_PATH, "utf-8");
  const words: WordRecord[] = JSON.parse(raw);

  // 1. 导入前数据校验
  const report = validateCorpus(words);
  console.log("【导入前本地校验】", {
    总词条数: report.totalCount,
    重复词条: report.duplicateCount,
    等级分布: report.levelCounts,
    年份合计不一致: report.yearSumMismatches,
    题型合计不一致: report.sectionSumMismatches,
    词形合计不一致: report.wordFormsSumMismatches,
    音标缺失: report.missingPhoneticCount,
    释义缺失: report.missingMeaningCount,
    谐音缺失: report.missingHomophonicCount,
    负数词频: report.negativeFrequencyCount,
  });

  if (!report.valid) {
    console.error("本地词库校验未通过：", report.errors);
    process.exit(1);
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secretKey =
    process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !secretKey || url.includes("your-project-ref")) {
    console.error(
      "缺少有效的 Supabase 服务端环境变量：请在 .env.local 中设置 NEXT_PUBLIC_SUPABASE_URL 和 SUPABASE_SECRET_KEY"
    );
    process.exit(1);
  }

  const supabase = createClient(url, secretKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // 2. 分批幂等 Upsert（重复执行不会产生重复数据）
  let imported = 0;
  for (let i = 0; i < words.length; i += BATCH_SIZE) {
    const batch = words.slice(i, i + BATCH_SIZE).map((w) => ({
      id: w.id,
      word: w.word,
      phonetic: w.phonetic,
      chinese_pronunciation: w.chinese_pronunciation,
      meanings: w.meanings,
      accepted_answers: w.accepted_answers,
      spelling_variants: w.spelling_variants,
      part_of_speech: w.part_of_speech,
      frequency_2021: w.frequency_2021,
      frequency_2022: w.frequency_2022,
      frequency_2023: w.frequency_2023,
      frequency_2024: w.frequency_2024,
      frequency_2025: w.frequency_2025,
      total_frequency: w.total_frequency,
      year_count: w.year_count,
      original_level: w.original_level,
      original_group: w.original_group,
      group_number: w.group_number,
      group_title: w.group_title,
      single_choice_frequency: w.single_choice_frequency,
      reading_frequency: w.reading_frequency,
      cloze_frequency: w.cloze_frequency,
      word_forms: w.word_forms,
      phrases: w.phrases,
      example_sentence: w.example_sentence,
      example_translation: w.example_translation,
      usage_note: w.usage_note,
      audio_url: w.audio_url,
      data_source: w.data_source,
    }));

    const { error } = await supabase
      .from("words")
      .upsert(batch, { onConflict: "id", ignoreDuplicates: false });

    if (error) {
      console.error(`批次 ${i + 1}-${i + batch.length} 导入失败：`, error.message);
      process.exit(1);
    }

    imported += batch.length;
    console.log(`已幂等写入 ${imported} / ${words.length} 词...`);
  }

  // 3. 导入后数据库二次核验
  const allDbWords: WordRecord[] = [];
  for (let offset = 0; offset < 4000; offset += 1000) {
    const { data, error } = await supabase
      .from("words")
      .select("*")
      .order("id", { ascending: true })
      .range(offset, offset + 999);
    if (error) {
      console.error("导入后回读校验失败：", error.message);
      process.exit(1);
    }
    if (!data || data.length === 0) break;
    allDbWords.push(...(data as unknown as WordRecord[]));
    if (data.length < 1000) break;
  }

  const dbReport = validateCorpus(allDbWords);
  console.log("【数据库导入后校验结果】", {
    校验通过: dbReport.valid,
    数据库词条总数: dbReport.totalCount,
    重复数: dbReport.duplicateCount,
    等级统计: dbReport.levelCounts,
  });

  if (!dbReport.valid) {
    console.error("数据库回读校验发现异常：", dbReport.errors);
    process.exit(1);
  }

  console.log("✅ 3000 词已全部幂等导入并通过完整性校验！");
}

main().catch((err) => {
  console.error("词库导入脚本异常退出：", err);
  process.exit(1);
});
