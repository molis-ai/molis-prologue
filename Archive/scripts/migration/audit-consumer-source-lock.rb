#!/usr/bin/env ruby
# frozen_string_literal: true

require "json"
require "open3"
require "set"

ROOT = File.expand_path("../..", __dir__)
LOCK_PATH = File.join(ROOT, "docs/items/ITEM-30-adeptify-compat-migration/migration/consumer-source-lock.json")
CONSUMER_IDS = %w[collision elsewhere flyleaf pocket-museum].freeze
SOURCE_EXTENSIONS = %w[.ts .tsx .mts .cts].freeze
EXCLUDED_SEGMENTS = %w[test tests __tests__].freeze

def run!(*argv)
  stdout, stderr, status = Open3.capture3(*argv)
  abort("#{argv.join(' ')} failed: #{stderr.strip}") unless status.success?
  stdout.strip
end

def source_files(repository_root)
  Dir[File.join(repository_root, "src", "**", "*")].select do |path|
    next false unless File.file?(path) && SOURCE_EXTENSIONS.include?(File.extname(path))
    relative = path.delete_prefix("#{repository_root}/")
    segments = relative.split("/")
    next false if (segments & EXCLUDED_SEGMENTS).any?
    next false if relative.match?(/\.(?:test|spec)\.(?:ts|tsx|mts|cts)\z/)
    true
  end.sort
end

def parse_adeptify_imports(repository_root)
  source_files(repository_root).flat_map do |path|
    relative = path.delete_prefix("#{repository_root}/")
    File.read(path, encoding: "UTF-8").scan(
      /import\s+(?:type\s+)?([\s\S]*?)\s+from\s+["']([^"']+)["']\s*;?/
    ).each_with_object([]) do |(clause, specifier), imports|
      next unless specifier.start_with?("@adeptify/client-core")
      brace = clause.match(/\{([\s\S]*?)\}/)
      symbols = if brace
                  brace[1].split(",").map do |entry|
                    entry.strip.sub(/^type\s+/, "").split(/\s+as\s+/).first.to_s
                  end.reject(&:empty?).sort
                else
                  []
                end
      abort("#{relative}: default/namespace Adeptify import is not inventory-safe") if symbols.empty?
      imports << { "file" => relative, "specifier" => specifier, "symbols" => symbols }
    end
  end.sort_by { |entry| [entry.fetch("file"), entry.fetch("specifier"), entry.fetch("symbols")] }
end

def all_design_ids(pattern, glob)
  Dir[File.join(ROOT, glob)].sort.each_with_object(Set.new) do |path, out|
    File.read(path, encoding: "UTF-8").scan(pattern) { |match| out << match.first }
  end
end

lock = JSON.parse(File.read(LOCK_PATH, encoding: "UTF-8"))
abort("consumer source lock schemaVersion must be 1") unless lock.fetch("schemaVersion") == 1

source_ids = lock.fetch("sourceBaselines").map { |entry| entry.fetch("sourceId") }
abort("duplicate source baseline") unless source_ids.uniq.size == source_ids.size
lock.fetch("sourceBaselines").each do |source|
  repository_root = File.expand_path(source.fetch("repositoryRoot"), ROOT)
  revision = source.fetch("revision")
  run!("git", "-C", repository_root, "cat-file", "-e", "#{revision}^{commit}")
  next if source.fetch("role") == "frozen-nexus-capability-mine"
  actual = run!("git", "-C", repository_root, "rev-parse", "HEAD")
  abort("#{source.fetch('sourceId')}: expected #{revision}, got #{actual}") unless actual == revision
  abort("#{source.fetch('sourceId')}: repository is dirty") unless run!("git", "-C", repository_root, "status", "--porcelain").empty?
end

contract_ids = all_design_ids(/\b(CTR-ITEM-\d{2}-\d{3})\b/, "docs/items/ITEM-*/contract.md")
behavior_ids = all_design_ids(/\b(BEH-ITEM-\d{2}-\d{3})\b/, "docs/items/ITEM-*/behavior.md")
consumer_ids = lock.fetch("consumers").map { |entry| entry.fetch("consumerId") }
abort("consumer set must be exact") unless consumer_ids.sort == CONSUMER_IDS

summary = []
lock.fetch("consumers").each do |consumer|
  consumer_id = consumer.fetch("consumerId")
  repository_root = File.expand_path(consumer.fetch("repositoryRoot"), ROOT)
  actual_revision = run!("git", "-C", repository_root, "rev-parse", "HEAD")
  abort("#{consumer_id}: expected #{consumer.fetch('revision')}, got #{actual_revision}") unless actual_revision == consumer.fetch("revision")
  abort("#{consumer_id}: repository is dirty") unless run!("git", "-C", repository_root, "status", "--porcelain").empty?

  package = JSON.parse(File.read(File.join(repository_root, "package.json"), encoding: "UTF-8"))
  actual_dependency = package.fetch("dependencies", {}).fetch("@adeptify/client-core", nil) ||
    package.fetch("devDependencies", {}).fetch("@adeptify/client-core", nil)
  abort("#{consumer_id}: dependency drift") unless actual_dependency == consumer.fetch("dependency")

  expected_imports = consumer.fetch("productionImports").sort_by { |entry| [entry.fetch("file"), entry.fetch("specifier"), entry.fetch("symbols")] }
  actual_imports = parse_adeptify_imports(repository_root)
  abort("#{consumer_id}: production import inventory drift") unless actual_imports == expected_imports

  contracts = consumer.fetch("targetContracts")
  behaviors = consumer.fetch("targetBehaviors")
  abort("#{consumer_id}: targetContracts not sorted/unique") unless contracts == contracts.sort.uniq
  abort("#{consumer_id}: targetBehaviors not sorted/unique") unless behaviors == behaviors.sort.uniq
  missing_contracts = contracts.reject { |id| contract_ids.include?(id) }
  missing_behaviors = behaviors.reject { |id| behavior_ids.include?(id) }
  abort("#{consumer_id}: missing Contracts #{missing_contracts.join(',')}") unless missing_contracts.empty?
  abort("#{consumer_id}: missing Behaviors #{missing_behaviors.join(',')}") unless missing_behaviors.empty?

  external = consumer.fetch("externalExecution")
  writes = external.fetch("writeAllowlist")
  abort("#{consumer_id}: external write allowlist not sorted/unique") unless writes == writes.sort.uniq
  imported_files = expected_imports.map { |entry| entry.fetch("file") }.uniq
  missing_import_writes = imported_files.reject { |path| writes.include?(path) }
  abort("#{consumer_id}: external write allowlist omits imported files #{missing_import_writes.join(',')}") unless missing_import_writes.empty?
  required_external_paths = [
    "package.json",
    external.fetch("lockfile"),
    "src-tauri/Cargo.toml",
    "src-tauri/Cargo.lock",
    "src-tauri/capabilities/default.json",
    "src-tauri/src/lib.rs"
  ]
  missing_external_paths = required_external_paths.reject { |path| writes.include?(path) }
  abort("#{consumer_id}: external write allowlist misses required paths #{missing_external_paths.join(',')}") unless missing_external_paths.empty?
  expected_manager = external.fetch("lockfile") == "pnpm-lock.yaml" ? "pnpm" : "npm"
  abort("#{consumer_id}: package manager/lockfile mismatch") unless external.fetch("packageManager") == expected_manager

  commands = [external.fetch("install")] + external.fetch("validations")
  command_ids = commands.map { |command| command.fetch("id") }
  abort("#{consumer_id}: duplicate external command id") unless command_ids.uniq.size == command_ids.size
  commands.each do |command|
    abort("#{consumer_id}: external command cwd must be repository root") unless command.fetch("cwd") == "."
    abort("#{consumer_id}: external command environment must be empty") unless command.fetch("environmentAllowlist").empty?
    program = command.fetch("program")
    args = command.fetch("args")
    if program == "cargo"
      abort("#{consumer_id}: cargo validation must pin src-tauri manifest") unless args.include?("--manifest-path") && args.include?("src-tauri/Cargo.toml")
    elsif command.fetch("id") == "install-dependencies"
      expected_install = program == "pnpm" ? ["install", "--frozen-lockfile"] : ["ci"]
      abort("#{consumer_id}: dependency install command drift") unless args == expected_install
    else
      script = program == "npm" ? (args[0] == "run" ? args[1] : nil) : args[0]
      abort("#{consumer_id}: external command does not resolve a package script") unless script && package.fetch("scripts", {}).key?(script)
    end
  end

  summary << {
    "consumerId" => consumer_id,
    "revision" => actual_revision,
    "productionImportDeclarations" => actual_imports.size,
    "productionImportFiles" => actual_imports.map { |entry| entry.fetch("file") }.uniq.size,
    "targetContracts" => contracts.size,
    "targetBehaviors" => behaviors.size,
    "externalWritePaths" => writes.size,
    "externalValidations" => external.fetch("validations").size
  }
end

puts JSON.pretty_generate({ "ok" => true, "sourceBaselines" => source_ids.size, "consumers" => summary })
