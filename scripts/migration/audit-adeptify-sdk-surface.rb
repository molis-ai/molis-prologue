#!/usr/bin/env ruby
# frozen_string_literal: true

require "digest"
require "json"
require "open3"

ROOT = File.expand_path("../..", __dir__)
MANIFEST_PATH = File.join(ROOT, "docs/items/ITEM-30-adeptify-compat-migration/migration/adeptify-sdk-surface-disposition.json")
CONSUMER_LOCK_PATH = File.join(ROOT, "docs/items/ITEM-30-adeptify-compat-migration/migration/consumer-source-lock.json")

def fail!(message)
  warn("FAIL: #{message}")
  exit(1)
end

def run!(*argv)
  stdout, stderr, status = Open3.capture3(*argv)
  fail!("command failed: #{argv.join(' ')}\n#{stderr}") unless status.success?
  stdout
end

def digest(bytes)
  "sha256:#{Digest::SHA256.hexdigest(bytes)}"
end

def parse_report(bytes)
  current = nil
  entrypoints = {}
  declared_entrypoints = nil
  declared_rows = nil
  package_name = nil
  package_version = nil

  bytes.each_line do |line|
    package_name = Regexp.last_match(1) if line.match?(/^- Package: `([^`]+)`/) && (line =~ /^- Package: `([^`]+)`/)
    package_version = Regexp.last_match(1) if line.match?(/^- SDK version: `([^`]+)`/) && (line =~ /^- SDK version: `([^`]+)`/)
    declared_entrypoints = Regexp.last_match(1).to_i if line.match?(/^- Public entrypoints: `([0-9]+)`/) && (line =~ /^- Public entrypoints: `([0-9]+)`/)
    declared_rows = Regexp.last_match(1).to_i if line.match?(/^- Exported symbols: `([0-9]+)`/) && (line =~ /^- Exported symbols: `([0-9]+)`/)
    if line =~ /^## `([^`]+)`/
      current = Regexp.last_match(1)
      entrypoints[current] = { "symbols" => [], "declarationGraphDigest" => nil }
    elsif current && line =~ /^- Declaration graph: `(sha256:[0-9a-f]{64})`/
      entrypoints.fetch(current)["declarationGraphDigest"] = Regexp.last_match(1)
    elsif current && line =~ /^\| `([^`]+)` \| ([^|]+) \|/
      entrypoints.fetch(current).fetch("symbols") << { "name" => Regexp.last_match(1), "kind" => Regexp.last_match(2).strip }
    end
  end

  {
    "packageName" => package_name,
    "packageVersion" => package_version,
    "declaredEntrypoints" => declared_entrypoints,
    "declaredRows" => declared_rows,
    "entrypoints" => entrypoints
  }
end

manifest = JSON.parse(File.read(MANIFEST_PATH, encoding: "UTF-8"))
consumer_lock = JSON.parse(File.read(CONSUMER_LOCK_PATH, encoding: "UTF-8"))
source = manifest.fetch("source")
repository = source.fetch("repositoryPath")
report_relative = source.fetch("apiReportRelativePath")
report_path = File.join(repository, report_relative)

head = run!("git", "-C", repository, "rev-parse", "HEAD").strip
fail!("Adeptify HEAD drift: #{head}") unless head == source.fetch("currentRevision")
fail!("Adeptify worktree is dirty") unless run!("git", "-C", repository, "status", "--porcelain").empty?

current_bytes = File.binread(report_path)
baseline_bytes = run!("git", "-C", repository, "show", "#{source.fetch('baselineRevision')}:#{report_relative}")
fail!("current API report digest drift") unless digest(current_bytes) == source.fetch("apiReportDigest")
fail!("baseline/current public surface differs; issue a reviewed manifest revision") unless digest(baseline_bytes) == digest(current_bytes)

report = parse_report(current_bytes)
fail!("package name drift") unless report.fetch("packageName") == source.fetch("packageName")
fail!("package version drift") unless report.fetch("packageVersion") == source.fetch("packageVersion")

entrypoint_rows = manifest.fetch("entrypoints")
fail!("entrypoints are not canonical-sorted") unless entrypoint_rows.map { |row| row.fetch("specifier") } == entrypoint_rows.map { |row| row.fetch("specifier") }.sort
fail!("entrypoint exact set drift") unless entrypoint_rows.map { |row| row.fetch("specifier") } == report.fetch("entrypoints").keys.sort
entrypoint_rows.each do |row|
  actual = report.fetch("entrypoints").fetch(row.fetch("specifier"))
  fail!("entrypoint symbol count drift: #{row.fetch('specifier')}") unless row.fetch("exportedSymbols") == actual.fetch("symbols").size
  fail!("entrypoint declaration digest drift: #{row.fetch('specifier')}") unless row.fetch("declarationGraphDigest") == actual.fetch("declarationGraphDigest")
  fail!("replacement specifiers not canonical-sorted: #{row.fetch('specifier')}") unless row.fetch("replacementSpecifiers") == row.fetch("replacementSpecifiers").sort
end

symbol_records = report.fetch("entrypoints").each_with_object({}) do |(specifier, entry), out|
  entry.fetch("symbols").each do |symbol|
    record = (out[symbol.fetch("name")] ||= { "name" => symbol.fetch("name"), "kind" => symbol.fetch("kind"), "entrypoints" => [] })
    fail!("symbol kind conflict: #{symbol.fetch('name')}") unless record.fetch("kind") == symbol.fetch("kind")
    record.fetch("entrypoints") << specifier
  end
end
symbol_records.each_value { |record| record.fetch("entrypoints").sort! }
canonical_records = symbol_records.values.sort_by { |record| record.fetch("name") }

groups = manifest.fetch("groups")
fail!("groups are not canonical-sorted") unless groups.map { |group| group.fetch("groupId") } == groups.map { |group| group.fetch("groupId") }.sort
fail!("duplicate group id") unless groups.map { |group| group.fetch("groupId") }.uniq.size == groups.size
assignments = Hash.new { |hash, key| hash[key] = [] }
groups.each do |group|
  fail!("symbols not canonical-sorted: #{group.fetch('groupId')}") unless group.fetch("symbols") == group.fetch("symbols").sort
  fail!("source entrypoints not canonical-sorted: #{group.fetch('groupId')}") unless group.fetch("sourceEntrypoints") == group.fetch("sourceEntrypoints").sort
  %w[targetItems targetContractIds targetBehaviorIds].each do |field|
    fail!("#{field} not canonical-sorted: #{group.fetch('groupId')}") unless group.fetch(field) == group.fetch(field).sort
  end
  group.fetch("symbols").each { |name| assignments[name] << group.fetch("groupId") }
  actual_entrypoints = group.fetch("symbols").flat_map { |name| symbol_records.fetch(name, { "entrypoints" => [] }).fetch("entrypoints") }.uniq.sort
  fail!("group source entrypoint drift: #{group.fetch('groupId')}") unless actual_entrypoints == group.fetch("sourceEntrypoints")
  group.fetch("targetItems").each do |item_id|
    fail!("target Item missing: #{item_id}") if Dir[File.join(ROOT, "docs/items/#{item_id}-*")].empty?
  end
  group.fetch("targetContractIds").each do |contract_id|
    item_id = contract_id[/CTR-(ITEM-[0-9]{2})-/, 1]
    path = Dir[File.join(ROOT, "docs/items/#{item_id}-*/contract.md")].first
    fail!("target Contract missing: #{contract_id}") unless path && File.read(path, encoding: "UTF-8").include?(contract_id)
  end
  group.fetch("targetBehaviorIds").each do |behavior_id|
    item_id = behavior_id[/BEH-(ITEM-[0-9]{2})-/, 1]
    path = Dir[File.join(ROOT, "docs/items/#{item_id}-*/behavior.md")].first
    fail!("target Behavior missing: #{behavior_id}") unless path && File.read(path, encoding: "UTF-8").include?(behavior_id)
  end
end

missing = symbol_records.keys.reject { |name| assignments.key?(name) }
extra = assignments.keys.reject { |name| symbol_records.key?(name) }
duplicates = assignments.select { |_name, group_ids| group_ids.size != 1 }
fail!("unclassified symbols: #{missing.join(', ')}") unless missing.empty?
fail!("unknown manifest symbols: #{extra.join(', ')}") unless extra.empty?
fail!("duplicate symbol assignments: #{duplicates.inspect}") unless duplicates.empty?

closure = manifest.fetch("closure")
fail!("entrypoint count closure drift") unless closure.fetch("expectedEntrypoints") == report.fetch("declaredEntrypoints") && report.fetch("entrypoints").size == report.fetch("declaredEntrypoints")
actual_rows = report.fetch("entrypoints").values.sum { |entry| entry.fetch("symbols").size }
fail!("export row closure drift") unless closure.fetch("expectedExportedRows") == report.fetch("declaredRows") && actual_rows == report.fetch("declaredRows")
fail!("unique symbol closure drift") unless closure.fetch("expectedUniqueSymbols") == symbol_records.size
fail!("group count closure drift") unless closure.fetch("expectedGroupCount") == groups.size
fail!("symbol set digest drift") unless closure.fetch("symbolSetDigest") == digest(JSON.generate(canonical_records))

consumer_symbols = consumer_lock.fetch("consumers").flat_map do |consumer|
  consumer.fetch("productionImports").flat_map { |entry| entry.fetch("symbols") }
end.uniq.sort
consumer_missing = consumer_symbols.reject { |name| symbol_records.key?(name) }
fail!("consumer imports unknown SDK symbols: #{consumer_missing.join(', ')}") unless consumer_missing.empty?
consumer_unmigratable = consumer_symbols.select do |name|
  group = groups.find { |candidate| candidate.fetch("symbols").include?(name) }
  !group.fetch("consumerCompatEligible") || group.fetch("migrationMechanism") == "none" || group.fetch("canonicalExposure") == "none"
end
fail!("consumer symbols without migration: #{consumer_unmigratable.join(', ')}") unless consumer_unmigratable.empty?

puts JSON.pretty_generate(
  "ok" => true,
  "entrypoints" => report.fetch("entrypoints").size,
  "exportedRows" => actual_rows,
  "uniqueSymbols" => symbol_records.size,
  "groups" => groups.size,
  "consumerSymbols" => consumer_symbols.size,
  "surfaceDigest" => closure.fetch("symbolSetDigest")
)
