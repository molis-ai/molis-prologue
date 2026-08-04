#!/usr/bin/env ruby
# frozen_string_literal: true

require "digest"
require "json"
require "set"
require "yaml"

# Deterministic compiler and fail-closed validator for the Prologue
# requirement -> Item -> CTR -> BEH -> Work Order -> evidence manifest.
#
# This file owns no product status. Source requirements, owners, contracts,
# behaviors and execution authorization remain in their documented SSOTs.
class TraceabilityCompiler
  ROOT = File.expand_path("../..", __dir__)
  MANIFEST_PATH = "docs/coverage/traceability-manifest.yaml"
  SCHEMA_PATH = "docs/development/schemas/traceability-manifest.schema.json"
  NEXUS_INDEX_DIGEST = "sha256:42e25aa1d645dfe27ada703f94e52bd14cb1fc805b9b27f4cddf38c4ed12e08e"
  AGGREGATE_ALL_P0_GATE_REFS = [
    "aggregate:all-193-P0-required-links",
    "aggregate:all-193-P0-evidence-accepted",
    "gate:ITEM-01:public-api-report",
    "gate:ITEM-01:testing",
    "gate:ITEM-01:docs",
    "gate:ITEM-01:package",
    "policy:fail-closed"
  ].sort.freeze

  FUNCTIONAL_ID = /\A(?:R|M|S|F|A|P|HK|CP|PL|ADM|C|MEM|SK|T|MCP|AR|SRC|H|O|U|WS|FEED|CARD|DST|SYNC|APP|KIT|DLV|DS|MIG|REL|DX|TRC)-[A-Za-z0-9]+\z/
  ITEM_ID = /\AITEM-(?:0[1-9]|1[0-9]|2[0-9]|30)\z/

  PRIMARY_OWNER = {
    "R-06" => "ITEM-01", "R-07" => "ITEM-02", "R-08" => "ITEM-25", "R-09" => "ITEM-02",
    "A-06" => "ITEM-17", "A-24" => "ITEM-14", "A-31" => "ITEM-25", "A-32" => "ITEM-17",
    "A-33" => "ITEM-26", "A-34" => "ITEM-25", "A-35" => "ITEM-26", "A-37" => "ITEM-24",
    "A-38" => "ITEM-25", "A-01b" => "ITEM-08",
    "T-04b" => "ITEM-14", "T-05b" => "ITEM-13", "T-19" => "ITEM-23", "T-20" => "ITEM-12",
    "H-07" => "ITEM-12", "H-08" => "ITEM-12", "H-10" => "ITEM-26", "H-12" => "ITEM-26",
    "O-03" => "ITEM-01", "O-04" => "ITEM-01", "CARD-01" => "ITEM-24",
    "U-01" => "ITEM-03", "WS-01" => "ITEM-25", "WS-02" => "ITEM-26", "WS-03" => "ITEM-26",
    "WS-04" => "ITEM-26", "FEED-01" => "ITEM-26", "DST-01" => "ITEM-26", "SYNC-01" => "ITEM-26",
    "KIT-01" => "ITEM-01", "KIT-02" => "ITEM-01", "KIT-03" => "ITEM-01", "KIT-04" => "ITEM-01",
    "KIT-05" => "ITEM-01", "KIT-06" => "ITEM-01",
    "REL-01" => "ITEM-02", "REL-02" => "ITEM-04", "REL-03" => "ITEM-04", "REL-04" => "ITEM-16",
    "REL-05" => "ITEM-03", "REL-06" => "ITEM-24",
    "DX-01" => "ITEM-01", "DX-02" => "ITEM-01", "DX-03" => "ITEM-01",
    "TRC-01" => "ITEM-24", "TRC-02" => "ITEM-24", "TRC-03" => "ITEM-24",
    "ADM-01" => "ITEM-18", "ADM-02" => "ITEM-20", "ADM-03" => "ITEM-14", "ADM-04" => "ITEM-21",
    "ADM-05" => "ITEM-19", "ADM-06" => "ITEM-23", "ADM-07" => "ITEM-03", "ADM-08" => "ITEM-12",
    "ADM-09" => "ITEM-15", "ADM-10" => "ITEM-22"
  }.freeze

  CONSUMER_ONLY = {
    "A-35" => ["ITEM-17"],
    "SYNC-01" => ["ITEM-04"],
    "KIT-01" => ["ITEM-27"],
    "KIT-02" => ["ITEM-05", "ITEM-14", "ITEM-20"],
    "KIT-03" => ["ITEM-27"],
    "KIT-05" => ["ITEM-27"],
    "KIT-06" => ["ITEM-27"],
    "MIG-05" => ["ITEM-21"],
    "MIG-06" => ["ITEM-04", "ITEM-13"]
  }.freeze

  GOVERNANCE_CONSUMER = {
    "AC-13" => ["ITEM-01"],
    "AC-24" => ["ITEM-30"]
  }.freeze

  GOVERNANCE_OWNER = {
    "G1" => "ITEM-01", "G2" => "ITEM-01", "G3" => "ITEM-01", "G4" => "ITEM-01", "G5" => "ITEM-01",
    "G6" => "ITEM-01", "G7" => "ITEM-01", "G8" => "ITEM-30", "G9" => "ITEM-27", "G10" => "ITEM-30",
    "SEC-01" => "ITEM-03", "SEC-02" => "ITEM-12", "SEC-03" => "ITEM-12", "SEC-04" => "ITEM-12",
    "SEC-05" => "ITEM-10", "SEC-06" => "ITEM-02", "SEC-07" => "ITEM-21", "SEC-08" => "ITEM-12",
    "SEC-09" => "ITEM-24", "SEC-10" => "ITEM-12", "SEC-11" => "ITEM-12", "SEC-12" => "ITEM-16",
    "SEC-13" => "ITEM-22", "SEC-14" => "ITEM-06", "SEC-15" => "ITEM-07",
    "AC-1" => "ITEM-01", "AC-2" => "ITEM-01", "AC-3" => "ITEM-10", "AC-4" => "ITEM-10",
    "AC-5" => "ITEM-01", "AC-6" => "ITEM-01", "AC-7" => "ITEM-12", "AC-8" => "ITEM-12",
    "AC-9" => "ITEM-15", "AC-10" => "ITEM-16", "AC-11" => "ITEM-17", "AC-12" => "ITEM-01",
    "AC-13" => "ITEM-06", "AC-14" => "ITEM-07", "AC-15" => "ITEM-01", "AC-16" => "ITEM-01",
    "AC-17" => "ITEM-20", "AC-18" => "ITEM-09", "AC-19" => "ITEM-01", "AC-20" => "ITEM-30",
    "AC-21" => "ITEM-27", "AC-22" => "ITEM-30", "AC-23" => "ITEM-30", "AC-24" => "ITEM-01",
    "AC-25" => "ITEM-29", "AC-26" => "ITEM-28"
  }.freeze

  EXPECTED_TARGETS = {
    "ITEM-01" => %w[M1 M2 M7 M8], "ITEM-02" => %w[M2 V1.x], "ITEM-03" => %w[M2 V1.x],
    "ITEM-04" => %w[M2 P2 V1.x], "ITEM-05" => %w[M2 V1.x], "ITEM-06" => %w[M2 M3 M4 M5 M6 M7],
    "ITEM-07" => %w[M3], "ITEM-08" => %w[M3], "ITEM-09" => %w[M4 V1.x], "ITEM-10" => %w[M3],
    "ITEM-11" => %w[M4 V1.x], "ITEM-12" => %w[M2 M3 V1.x], "ITEM-13" => %w[M3 V1.x],
    "ITEM-14" => %w[M3 M5 V1.x], "ITEM-15" => %w[M5 V1.x], "ITEM-16" => %w[M5 V1.x],
    "ITEM-17" => %w[M5 P2 V1.x], "ITEM-18" => %w[M6 V1.x], "ITEM-19" => %w[M6 V1.x],
    "ITEM-20" => %w[M6 V1.x], "ITEM-21" => %w[M6 V1.x], "ITEM-22" => %w[M6 P2 V1.x],
    "ITEM-23" => %w[M7], "ITEM-24" => %w[M2 M3 M4 M5 M6 M7 M8 V1.x],
    "ITEM-25" => %w[V1.x], "ITEM-26" => %w[P2], "ITEM-27" => %w[M2 M8], "ITEM-28" => %w[M6],
    "ITEM-29" => %w[M5 P2], "ITEM-30" => %w[M8]
  }.freeze

  # Each tuple is an exact owning Contract/Behavior pair. The compiler still
  # requires one Work Order to declare the requirement, produce the CTR, name
  # the BEH and contain a validation command proving both.
  PAIRS = {
    "ITEM-01" => {
      "R-06" => [[1, 1]], "O-03" => [[3, 3]], "O-04" => [[3, 3]],
      "KIT-01" => [[6, 13]], "KIT-02" => [[7, 14]], "KIT-03" => [[7, 14]],
      "KIT-04" => [[7, 14]], "KIT-05" => [[7, 14]], "KIT-06" => [[7, 14]],
      "DX-01" => [[7, 14]], "DX-02" => [[7, 14]], "DX-03" => [[7, 14]],
      "TRC-01" => [[4, 1]], "TRC-02" => [[4, 3]], "TRC-03" => [[4, 9]],
      "G1" => [[2, 8]], "G2" => [[3, 3]], "G3" => [[7, 14]],
      "G4" => [[9, 16]], "G5" => [[9, 16]], "G6" => [[3, 3]], "G7" => [[3, 3]],
      "AC-2" => [[2, 8]],
      "AC-1" => [[3, 3]], "AC-5" => [[8, 15]], "AC-6" => [[1, 1]],
      "AC-12" => [[9, 16]], "AC-13" => [[8, 15]], "AC-15" => [[9, 16]],
      "AC-16" => [[9, 16]], "AC-19" => [[3, 3]], "AC-24" => [[7, 14]]
    },
    "ITEM-02" => {
      "R-01" => [[1, 3]], "R-02" => [[2, 2]], "R-03" => [[3, 8]], "R-04" => [[5, 7]],
      "R-05" => [[1, 11]], "R-07" => [[2, 12]], "R-09" => [[8, 15]], "REL-01" => [[7, 10]],
      "SEC-06" => [[5, 7]]
    },
    "ITEM-03" => {
      "M-01" => [[1, 1]], "M-02" => [[3, 2]], "M-03" => [[2, 3]], "M-04" => [[2, 3]],
      "M-05" => [[4, 5]], "M-06" => [[5, 10]], "M-07" => [[4, 1]], "M-08" => [[4, 4]],
      "M-09" => [[11, 19]], "M-10" => [[6, 8]], "M-10b" => [[6, 8]], "U-01" => [[12, 20]],
      "A-23" => [[9, 18]], "ADM-07" => [[2, 3], [3, 9]], "REL-05" => [[4, 8]], "SEC-01" => [[2, 11]]
    },
    "ITEM-04" => {
      "S-01" => [[10, 15]], "S-02" => [[1, 11]], "S-03" => [[6, 10]], "S-04" => [[2, 5]],
      "S-05" => [[8, 8]], "S-06" => [[5, 17], [6, 17]], "S-07" => [[1, 7]],
      "S-08" => [[4, 9]], "S-09" => [[12, 19]], "S-10" => [[9, 11]],
      "REL-01" => [[7, 5]], "REL-02" => [[4, 9]], "REL-03" => [[6, 17], [14, 21]], "REL-05" => [[8, 8]],
      "REL-06" => [[14, 21]], "M-07" => [[14, 21]], "SYNC-01" => [[13, 20]], "MIG-06" => [[14, 21]]
    },
    "ITEM-05" => {
      "F-01" => [[1, 2], [2, 2]], "F-02" => [[4, 1], [5, 1]], "F-03" => [[2, 3], [5, 3]],
      "F-04" => [[10, 14]], "M-10b" => [[9, 13]], "KIT-02" => [[7, 10]], "DX-01" => [[7, 10]], "DX-02" => [[7, 10]]
    },
    "ITEM-06" => {
      "ADM-01" => [[7, 12]], "ADM-02" => [[7, 12]], "ADM-03" => [[7, 12]], "ADM-04" => [[7, 12]],
      "ADM-05" => [[7, 12]], "ADM-06" => [[7, 12]], "ADM-07" => [[7, 12]], "ADM-08" => [[7, 12]],
      "ADM-09" => [[7, 12]], "ADM-10" => [[7, 12]], "SEC-14" => [[5, 7]],
      "AC-13" => [[7, 12]]
    },
    "ITEM-07" => { "SEC-15" => [[2, 4]], "AC-14" => [[2, 1]] },
    "ITEM-08" => {
      "A-01" => [[6, 1]], "A-01b" => [[2, 9]], "A-02" => [[1, 6]], "A-03" => [[3, 10]],
      "A-22" => [[4, 11]], "A-23" => [[5, 5]]
    },
    "ITEM-09" => {
      "A-04" => [[1, 1]], "A-05" => [[2, 8]], "A-07" => [[3, 1]], "A-08" => [[4, 3]],
      "A-08b" => [[5, 4]], "A-09" => [[4, 4]], "A-09b" => [[7, 14]], "A-09c" => [[7, 14]],
      "A-29" => [[6, 13]], "AC-18" => [[5, 3]]
    },
    "ITEM-10" => {
      "A-10" => [[2, 2]], "A-11" => [[3, 8]], "A-12" => [[4, 1]], "A-13" => [[5, 9]],
      "SEC-05" => [[4, 5]], "AC-3" => [[3, 1]], "AC-4" => [[5, 5]]
    },
    "ITEM-11" => {
      "A-14" => [[2, 1]], "A-15" => [[3, 8]], "A-15b" => [[3, 8]], "A-25" => [[5, 5]],
      "A-25b" => [[6, 9]], "A-26" => [[4, 8]], "A-27" => [[6, 9]], "A-28" => [[6, 9]],
      "A-30" => [[6, 10]]
    },
    "ITEM-12" => {
      "A-16" => [[4, 8]], "A-17" => [[3, 7]], "P-01" => [[3, 1]], "P-02" => [[5, 9]],
      "P-03" => [[5, 1]], "P-04" => [[4, 8]], "P-04b" => [[4, 2]], "P-04c" => [[4, 2]],
      "P-05" => [[6, 7]], "P-06" => [[3, 2]], "P-07" => [[6, 7]], "P-08" => [[5, 9]],
      "H-07" => [[5, 9]], "H-08" => [[5, 1]], "T-20" => [[3, 2]], "ADM-08" => [[6, 6]],
      "SEC-02" => [[5, 2]], "SEC-03" => [[5, 2]], "SEC-04" => [[5, 2]], "SEC-08" => [[4, 8]],
      "SEC-10" => [[3, 1]], "SEC-11" => [[3, 10]], "SEC-15" => [[3, 10]],
      "AC-7" => [[4, 8]], "AC-8" => [[5, 1]]
    },
    "ITEM-13" => {
      "H-01" => [[1, 1]], "H-02" => [[3, 1]], "H-03" => [[4, 1]], "H-04" => [[5, 2]],
      "H-05" => [[5, 3]], "H-06" => [[1, 5]], "H-09" => [[11, 10]], "H-11" => [[11, 10]],
      "T-04b" => [[4, 1]], "T-05" => [[11, 1]], "T-05b" => [[8, 6]], "T-11" => [[3, 1]],
      "T-16" => [[6, 2]], "REL-03" => [[13, 11]], "REL-04" => [[4, 5]], "REL-06" => [[13, 11]],
      "M-07" => [[13, 11]], "MIG-06" => [[13, 11]]
    },
    "ITEM-14" => {
      "T-01" => [[1, 2]], "T-02" => [[3, 1]], "T-03" => [[4, 8]], "T-04" => [[4, 8]],
      "T-04b" => [[7, 8]], "T-05" => [[7, 1]], "T-06" => [[6, 9]], "T-07" => [[2, 1]],
      "T-08" => [[3, 4]], "T-09" => [[2, 7]], "T-10" => [[8, 7]], "T-11" => [[7, 1]],
      "T-12" => [[13, 11]], "T-13" => [[8, 7]], "T-14" => [[5, 6]], "T-15" => [[8, 7]],
      "T-16" => [[7, 1]], "T-17" => [[1, 1]], "T-18" => [[7, 10]], "A-24" => [[5, 6]],
      "KIT-02" => [[11, 1]], "DX-02" => [[11, 1]], "ADM-03" => [[1, 1]]
    },
    "ITEM-15" => {
      "HK-01" => [[4, 1]], "HK-02" => [[5, 8], [12, 12]], "HK-03" => [[11, 11]],
      "HK-04" => [[13, 17]], "HK-05" => [[13, 17]], "HK-06" => [[13, 17]], "HK-07" => [[6, 13]],
      "HK-07b" => [[6, 18]],
      "HK-08" => [[4, 9]], "ADM-09" => [[1, 15]], "SEC-09" => [[4, 9]], "AC-9" => [[5, 9]]
    },
    "ITEM-16" => {
      "CP-01" => [[1, 11], [2, 11]], "CP-02" => [[3, 1], [4, 1]], "CP-03" => [[2, 14]],
      "CP-04" => [[6, 9]], "REL-04" => [[11, 10]], "SEC-12" => [[6, 8]], "AC-10" => [[4, 1]]
    },
    "ITEM-17" => {
      "A-06" => [[6, 8]], "A-18" => [[4, 1], [5, 7]], "A-19" => [[11, 11]],
      "A-20" => [[12, 12]], "A-21" => [[13, 13]], "A-32" => [[6, 6]], "A-35" => [[14, 18]],
      "AC-11" => [[4, 1]]
    },
    "ITEM-18" => {
      "C-01" => [[1, 6], [2, 6]], "C-02" => [[1, 13]], "C-03" => [[3, 1]], "C-04" => [[3, 1]],
      "C-05" => [[3, 1]], "C-06" => [[11, 11]], "C-07" => [[4, 10]], "C-08" => [[5, 9]],
      "ADM-01" => [[2, 14]]
    },
    "ITEM-19" => {
      "MEM-01" => [[1, 1], [8, 5]], "MEM-02" => [[4, 1]], "MEM-02b" => [[2, 6]],
      "MEM-03" => [[4, 1]], "MEM-04" => [[9, 9]], "MEM-05" => [[4, 2]], "MEM-06" => [[8, 5]],
      "MEM-06b" => [[10, 10]], "MEM-07" => [[11, 15]], "ADM-05" => [[2, 13]]
    },
    "ITEM-20" => {
      "SK-01" => [[1, 2]], "SK-02" => [[2, 6]], "SK-03" => [[4, 4]], "SK-04" => [[5, 1]],
      "SK-05" => [[4, 8]], "SK-06" => [[4, 8]], "SK-07" => [[10, 12]], "SK-08" => [[1, 1]],
      "SK-09" => [[5, 1]], "SK-10" => [[9, 8]], "SK-11" => [[4, 1]], "SK-12" => [[4, 11]],
      "SK-13" => [[5, 5]], "ADM-02" => [[2, 13]], "KIT-02" => [[10, 9]], "DX-02" => [[7, 13]],
      "AC-17" => [[4, 1]]
    },
    "ITEM-21" => {
      "MCP-01" => [[4, 14]], "MCP-01b" => [[11, 13]], "MCP-02" => [[5, 8]], "MCP-03" => [[9, 5]],
      "MCP-04" => [[4, 7]], "MCP-05" => [[9, 11]], "MCP-06" => [[10, 9]], "MCP-07" => [[5, 11]],
      "ADM-04" => [[2, 13]], "SEC-07" => [[12, 14]], "MIG-05" => [[14, 16]]
    },
    "ITEM-22" => {
      "PL-01" => [[10, 1]], "PL-02" => [[11, 10]], "PL-03" => [[9, 9]], "PL-04" => [[4, 2]],
      "PL-05" => [[12, 12]], "ADM-10" => [[2, 13]], "SEC-13" => [[4, 2]]
    },
    "ITEM-23" => {
      "AR-01" => [[1, 1]], "AR-02" => [[4, 1]], "AR-03" => [[4, 1]], "AR-04" => [[4, 8]],
      "AR-05" => [[12, 1]], "AR-06" => [[5, 1]], "AR-07" => [[5, 5]], "AR-08" => [[10, 9]],
      "AR-09" => [[11, 10]], "T-19" => [[12, 1]], "ADM-06" => [[2, 1]],
      "SRC-01" => [[13, 11]], "SRC-02" => [[14, 12]], "SRC-03" => [[15, 13]],
      "SRC-04" => [[16, 14]], "SRC-05" => [[16, 15]], "SRC-06" => [[17, 16]],
      "SRC-07" => [[17, 17]], "SRC-08" => [[18, 18]], "SRC-09" => [[19, 19]], "SRC-10" => [[20, 20]]
    },
    "ITEM-24" => {
      "O-01" => [[12, 1], [14, 12]], "O-02" => [[3, 2]], "O-03" => [[9, 10]], "O-04" => [[9, 10]],
      "O-05" => [[5, 7]], "O-06" => [[9, 13]], "O-07" => [[10, 9], [13, 11]],
      "O-08" => [[12, 1]], "CARD-01" => [[12, 1]], "A-37" => [[9, 13]],
      "REL-04" => [[13, 11]], "REL-06" => [[9, 10]],
      "TRC-01" => [[11, 10], [15, 13]], "TRC-02" => [[15, 10]], "TRC-03" => [[11, 13]],
      "SEC-09" => [[14, 12]]
    },
    "ITEM-25" => {
      "R-08" => [[11, 8]], "A-31" => [[14, 11]], "A-34" => [[10, 9], [12, 10]],
      "A-38" => [[13, 12]], "WS-01" => [[14, 13]]
    },
    "ITEM-26" => {
      "A-33" => [[10, 9]], "H-10" => [[11, 10]], "H-12" => [[12, 11]],
      "WS-02" => [[13, 12]], "WS-03" => [[13, 12]], "WS-04" => [[13, 12]],
      "FEED-01" => [[14, 13]], "A-35" => [[15, 14]], "DST-01" => [[16, 15]],
      "SYNC-01" => [[17, 16]], "PL-03" => [[18, 17]]
    },
    "ITEM-27" => {
      "APP-01" => [[1, 2]], "APP-02" => [[3, 1], [5, 7]], "APP-03" => [[4, 8]],
      "APP-04" => [[4, 1]], "APP-05" => [[6, 11]], "APP-06" => [[7, 12]], "APP-07" => [[10, 9]],
      "APP-08" => [[11, 10]], "KIT-01" => [[11, 10]], "KIT-03" => [[10, 9]],
      "KIT-05" => [[11, 10]], "KIT-06" => [[11, 10]], "REL-01" => [[6, 11]], "REL-06" => [[12, 9]],
      "DX-01" => [[11, 10]], "DX-03" => [[11, 10]], "AC-21" => [[12, 12]],
      "G9" => [[13, 13]]
    },
    "ITEM-28" => {
      "DS-01" => [[1, 11]], "DS-02" => [[2, 12]], "DS-03" => [[3, 1]], "DS-04" => [[4, 1]],
      "DS-05" => [[6, 7]], "DS-06" => [[5, 9]], "DS-07" => [[5, 9]], "DS-08" => [[8, 11]],
      "DS-09" => [[2, 12]], "DS-10" => [[11, 10]], "AC-26" => [[11, 10]]
    },
    "ITEM-29" => {
      "DLV-01" => [[1, 3]], "DLV-02" => [[1, 1]], "DLV-03" => [[4, 5], [5, 8]],
      "DLV-04" => [[1, 2]], "DLV-05" => [[7, 4]], "DLV-06" => [[8, 7]], "DLV-07" => [[10, 13]],
      "DLV-08" => [[10, 3]], "DLV-09" => [[6, 6]], "DLV-10" => [[8, 14]], "AC-25" => [[12, 12]]
    },
    "ITEM-30" => {
      "MIG-01" => [[1, 1], [2, 2]], "MIG-02" => [[7, 5]], "MIG-03" => [[12, 13]],
      "MIG-04" => [[12, 13]], "MIG-05" => [[12, 13]], "MIG-06" => [[12, 13]],
      "MIG-07" => [[5, 3]], "MIG-08" => [[8, 8], [9, 9]], "MIG-09" => [[10, 11], [11, 12]],
      "MIG-10" => [[12, 13]], "DX-03" => [[12, 14]], "TRC-01" => [[14, 16]], "TRC-02" => [[14, 16]],
      "G8" => [[12, 13]], "G10" => [[12, 14]],
      "AC-20" => [[11, 11]], "AC-22" => [[12, 13]], "AC-23" => [[5, 3]], "AC-24" => [[12, 14]],
      "AC-19" => [[13, 16]]
    }
  }.freeze

  def initialize
    @gap_drafts = []
    @functional = parse_functional
    @work_orders = load_work_orders
    @contract_catalog, @behavior_catalog = load_design_catalog
    @evidence_paths = Dir[path("artifacts/evidence/work-orders/*.manifest.json")].sort.map { |absolute| absolute.delete_prefix("#{ROOT}/") }
    abort("Evidence Manifest parsing must be reviewed before any evidence can affect release") unless @evidence_paths.empty?
  end

  def compile
    links = []
    functional_entries = @functional.map do |requirement|
      primary = primary_owner(requirement.fetch("id"))
      declared_items = work_orders_for(requirement.fetch("id"), requirement.fetch("priority")).map { |work_order| work_order.fetch("itemId") }.uniq
      owner_items = (declared_items + [primary] + Array(CONSUMER_ONLY[requirement.fetch("id")])).uniq.sort
      gap_keys = []
      if !declared_items.include?(primary)
        gap_keys << add_gap(requirement.fetch("priority"), "missing-work-order", [requirement.fetch("id"), primary],
          "Primary owner has no same-priority Work Order declaring the exact requirement ID.",
          ["docs/development/ssot.md#3", "docs/work-orders/#{primary}/"])
      end

      row_keys = []
      owner_items.each do |item|
        role = owner_role(requirement.fetch("id"), item, primary)
        trace_links, trace_gap_keys = trace_for(requirement, item, role)
        links.concat(trace_links)
        row_keys.concat(trace_links.map { |link| link.fetch("rowKey") })
        gap_keys.concat(trace_gap_keys)
      end

      scope_state = requirement.fetch("priority") == "P0" ? "required" : (requirement.fetch("priority") == "P1" ? "gated" : "deferred")
      release_targets = links.select { |link| link.fetch("requirementId") == requirement.fetch("id") }
        .map { |link| link.dig("workOrder", "releaseTarget") }.uniq.sort
      release_targets = fallback_targets(primary, requirement.fetch("priority")) if release_targets.empty?
      verdict = links.any? { |link| link.fetch("requirementId") == requirement.fetch("id") && link.fetch("releaseVerdict") == "blocked-decision" } ? "blocked-decision" : "blocked-capability"
      closure_rule = if CONSUMER_ONLY.key?(requirement.fetch("id"))
                       "primary-plus-consumer-gates"
                     elsif scope_state == "deferred"
                       "deferred"
                     else
                       "all-required-links"
                     end

      {
        "id" => requirement.fetch("id"),
        "title" => requirement.fetch("title"),
        "priority" => requirement.fetch("priority"),
        "sourceTags" => requirement.fetch("sourceTags"),
        "sourceRef" => requirement.fetch("sourceRef"),
        "primaryOwnerItem" => primary,
        "ownerItems" => owner_items,
        "requiredConsumerItems" => Array(CONSUMER_ONLY[requirement.fetch("id")]).sort,
        "scopeState" => scope_state,
        "closureRule" => closure_rule,
        "releaseTargets" => release_targets,
        "linkRowKeys" => row_keys.sort,
        "gapIds" => gap_keys.uniq.sort,
        "releaseVerdict" => verdict
      }
    end

    governance = compile_governance(links)
    validate_work_order_sources
    add_global_gaps
    gaps, gap_id_by_key = finalize_gaps
    replace_gap_keys!(functional_entries, gap_id_by_key)
    governance.each_value { |inventory| replace_gap_keys!(inventory.fetch("entries"), gap_id_by_key) if inventory.is_a?(Hash) && inventory["entries"] }

    manifest = {
      "schemaVersion" => "1.0.0",
      "manifestRevision" => 1,
      "canonicalization" => {
        "encoding" => "UTF-8",
        "keyOrder" => "schema-defined",
        "arrayOrder" => "UTF-8 lexical by canonical identity",
        "rowKeyFormat" => "requirementId::ownerItem::ctrId::behId::workOrderId",
        "digestAlgorithm" => "sha256"
      },
      "sourceSnapshot" => source_snapshot,
      "inventories" => {
        "functional" => {
          "sourceSection" => "docs/requirements.md#5",
          "expectedTotal" => 279,
          "expectedPriorityCounts" => { "P0" => 193, "P1" => 74, "P2" => 12 },
          "entries" => functional_entries.sort_by { |entry| entry.fetch("id") }
        },
        "goals" => governance.fetch("goals"),
        "nonGoals" => governance.fetch("nonGoals"),
        "security" => governance.fetch("security"),
        "acceptance" => governance.fetch("acceptance"),
        "decisions" => governance.fetch("decisions")
      },
      "workOrders" => work_order_summaries,
      "links" => links.sort_by { |link| link.fetch("rowKey") },
      "gaps" => gaps,
      "release" => {
        "verdict" => "blocked-decision",
        "p0PassCount" => 0,
        "p0RequiredCount" => 193,
        "blockingDecisionIds" => governance.fetch("decisions").fetch("entries").select { |entry| entry.fetch("state") == "unconfirmed" }.map { |entry| entry.fetch("id") }.sort,
        "blockingCapabilityIds" => ["accepted-evidence", "gpt-5.6-luna/max"].sort
      }
    }
    validate_manifest!(manifest)
    YAML.dump(manifest)
  end

  def check!(bytes)
    compiled = compile
    abort("traceability manifest is not deterministic/current") unless compiled == bytes
    puts JSON.generate(summary(YAML.safe_load(bytes, [], [], true)))
  end

  private

  def path(relative)
    File.join(ROOT, relative)
  end

  def sha256_file(relative)
    "sha256:#{Digest::SHA256.file(path(relative)).hexdigest}"
  end

  def sha256_text(value)
    "sha256:#{Digest::SHA256.hexdigest(value)}"
  end

  def normalized_source_digest(source)
    relative = source.fetch("path")
    return nil unless File.file?(path(relative))
    scope = source.fetch("digestScope", "whole_file")
    return sha256_file(relative) if scope == "whole_file"

    text = File.read(path(relative), encoding: "UTF-8").gsub("\r\n", "\n")
    anchor = source.fetch("anchor")
    if scope == "registry_row"
      item_id = anchor[/ITEM-(?:0[1-9]|1[0-9]|2[0-9]|30)/]
      row = text.lines.find { |line| item_id && line.start_with?("| #{item_id} ") }
      return nil unless row
      return sha256_text("#{row.rstrip}\n")
    end

    return nil unless scope == "anchored_section"
    lines = text.lines
    start = lines.index { |line| line.include?(anchor) }
    return nil unless start
    first = lines.fetch(start)
    level = first[/\A(#+) /, 1]&.length
    finish = if level
               ((start + 1)...lines.length).find do |index|
                 heading_level = lines.fetch(index)[/\A(#+) /, 1]&.length
                 heading_level && heading_level <= level
               end || lines.length
             else
               start + 1
             end
    normalized = lines[start...finish].map(&:rstrip).join("\n") + "\n"
    sha256_text(normalized)
  end

  def source_set_digest(paths)
    canonical = paths.sort.map { |relative| "#{relative}\0#{sha256_file(relative)}\n" }.join
    sha256_text(canonical)
  end

  def clean(value)
    value.to_s.gsub(/\*\*|`/, "").strip
  end

  def table_cells(line)
    # Markdown rows are delimited by both a leading and a trailing pipe. Keep
    # internal empty cells, but never expose those delimiters as data cells.
    line.split("|", -1)[1...-1].map { |cell| clean(cell) }
  end

  def parse_functional
    text = File.read(path("docs/requirements.md"), encoding: "UTF-8")
    section = text[/^## 5\. 功能需求.*?(?=^## 6\.)/m]
    abort("requirements §5 missing") unless section
    rows = []
    section.each_line do |line|
      next unless line.start_with?("|")
      cells = table_cells(line)
      id = cells[0]
      next unless id && id.match?(FUNCTIONAL_ID)
      priority_cell = id.start_with?("ADM-") ? cells[-1] : cells[2]
      priority = priority_cell.to_s[/P[012]/]
      abort("priority missing for #{id}") unless priority
      source = id.start_with?("ADM-") ? "requirements-admin" : cells[3]
      source_tags = source.to_s.split(%r{/}).map { |tag| clean(tag) }.reject(&:empty?).sort
      source_tags = ["unspecified"] if source_tags.empty?
      rows << {
        "id" => id,
        "title" => cells[1],
        "priority" => priority,
        "sourceTags" => source_tags,
        "sourceRef" => "docs/requirements.md#5:#{id}"
      }
    end
    ids = rows.map { |row| row.fetch("id") }
    counts = rows.group_by { |row| row.fetch("priority") }.transform_values(&:size)
    abort("functional ID set invalid") unless rows.size == 279 && ids.uniq.size == 279 && counts == { "P0" => 193, "P1" => 74, "P2" => 12 }
    rows.sort_by { |row| row.fetch("id") }
  end

  def load_work_orders
    Dir[path("docs/work-orders/ITEM-*/*.json")].sort.map do |absolute|
      relative = absolute.delete_prefix("#{ROOT}/")
      json = JSON.parse(File.read(absolute, encoding: "UTF-8"))
      json["_path"] = relative
      json["_digest"] = sha256_file(relative)
      json
    end
  end

  def load_design_catalog
    contracts = {}
    behaviors = {}
    Dir[path("docs/items/ITEM-*/contract.md")].sort.each do |absolute|
      relative = absolute.delete_prefix("#{ROOT}/")
      item = relative[/ITEM-(?:0[1-9]|1[0-9]|2[0-9]|30)/]
      ids = File.read(absolute, encoding: "UTF-8").lines.map do |line|
        line[/\A(?:\#{1,6}\s+|\|\s*`?)(CTR-#{Regexp.escape(item)}-\d{3})\b/, 1]
      end.compact.uniq
      ids.each do |id|
        contracts[id] = { "path" => relative, "digest" => sha256_file(relative) }
      end
    end
    Dir[path("docs/items/ITEM-*/behavior.md")].sort.each do |absolute|
      relative = absolute.delete_prefix("#{ROOT}/")
      item = relative[/ITEM-(?:0[1-9]|1[0-9]|2[0-9]|30)/]
      ids = File.read(absolute, encoding: "UTF-8").lines.map do |line|
        line[/\A(?:\#{1,6}\s+|\|\s*`?)(BEH-#{Regexp.escape(item)}-\d{3})\b/, 1]
      end.compact.uniq
      ids.each do |id|
        behaviors[id] = { "path" => relative, "digest" => sha256_file(relative) }
      end
    end
    [contracts, behaviors]
  end

  def primary_owner(id)
    explicit = PRIMARY_OWNER[id]
    return explicit if explicit
    prefix = id.split("-").first
    item = case prefix
           when "R" then "ITEM-02"
           when "M" then "ITEM-03"
           when "S" then "ITEM-04"
           when "F" then "ITEM-05"
           when "P" then "ITEM-12"
           when "HK" then "ITEM-15"
           when "CP" then "ITEM-16"
           when "PL" then "ITEM-22"
           when "C" then "ITEM-18"
           when "MEM" then "ITEM-19"
           when "SK" then "ITEM-20"
           when "T" then "ITEM-14"
           when "MCP" then "ITEM-21"
           when "AR", "SRC" then "ITEM-23"
           when "H" then "ITEM-13"
           when "O", "CARD" then "ITEM-24"
           when "APP" then "ITEM-27"
           when "DLV" then "ITEM-29"
           when "DS" then "ITEM-28"
           when "MIG" then "ITEM-30"
           else
             if id.match?(/\AA-(?:01|02|03|22|23)/) then "ITEM-08"
             elsif id.match?(/\AA-(?:04|05|07|08|09|29)/) then "ITEM-09"
             elsif id.match?(/\AA-(?:10|11|12|13)/) then "ITEM-10"
             elsif id.match?(/\AA-(?:14|15|25|26|27|28|30)/) then "ITEM-11"
             elsif id.match?(/\AA-(?:16|17)/) then "ITEM-12"
             elsif id.match?(/\AA-(?:18|19|20|21)/) then "ITEM-17"
             end
           end
    abort("primary owner missing for #{id}") unless item&.match?(ITEM_ID)
    item
  end

  def owner_role(id, item, primary)
    return "primary" if item == primary
    return "consumer" if Array(CONSUMER_ONLY[id]).include?(item)
    "composite"
  end

  def work_orders_for(id, priority = nil, item = nil)
    @work_orders.select do |work_order|
      requirements = work_order.dig("contractCoverage", "requirements") || []
      next false unless requirements.include?(id)
      next false if item && work_order.fetch("itemId") != item
      delivery = work_order.fetch("deliveryPriority")
      priority.nil? || delivery == priority || delivery == "governance"
    end
  end

  def pair_hints(item, id)
    pairs = PAIRS.fetch(item, {})[id]
    return pairs if pairs
    # Governance IDs may deliberately share a domain's nearest exact clause;
    # they are never inferred by numeric range.
    []
  end

  def trace_for(requirement, item, role)
    id = requirement.fetch("id")
    priority = requirement.fetch("priority")
    gap_keys = []
    links = []
    pairs = pair_hints(item, id)
    if pairs.empty?
      gap_keys << add_gap(priority, "semantic-ambiguity", [id, item],
        "No reviewed exact requirement-to-CTR/BEH tuple exists for this declared owner/composite Work Order coverage.",
        ["docs/items/#{item}-*/contract.md", "docs/items/#{item}-*/behavior.md", "docs/work-orders/#{item}/"])
      return [links, gap_keys]
    end

    pairs.each do |contract_number, behavior_number|
      ctr_id = format("CTR-%s-%03d", item, contract_number)
      beh_id = format("BEH-%s-%03d", item, behavior_number)
      candidates = work_orders_for(id, priority, item).select do |work_order|
        produced_ids = (work_order.dig("contractCoverage", "produces") || []).map { |ref| ref.fetch("id") }
        behaviors = work_order.dig("contractCoverage", "behaviors") || []
        validation = work_order.fetch("validation").any? do |command|
          proves = command.fetch("proves")
          proves.include?(ctr_id) && proves.include?(beh_id)
        end
        evidence_proves = work_order.fetch("evidenceRequirements").flat_map { |entry| entry.fetch("proves") }
        evidence = evidence_proves.include?(ctr_id) && evidence_proves.include?(beh_id)
        produced_ids.include?(ctr_id) && behaviors.include?(beh_id) && validation && evidence
      end
      if candidates.empty?
        gap_keys << add_gap(priority, "missing-work-order", [id, item, ctr_id, beh_id],
          "No same-priority Work Order declares the requirement and proves the reviewed owning CTR/BEH tuple.",
          [@contract_catalog.dig(ctr_id, "path") || "missing:#{ctr_id}", @behavior_catalog.dig(beh_id, "path") || "missing:#{beh_id}", "docs/work-orders/#{item}/"])
        next
      end
      chosen = candidates.min_by do |work_order|
        own_contract_count = (work_order.dig("contractCoverage", "produces") || []).count { |ref| ref.fetch("id").start_with?("CTR-#{item}-") }
        own_behavior_count = (work_order.dig("contractCoverage", "behaviors") || []).count { |value| value.start_with?("BEH-#{item}-") }
        [own_contract_count * own_behavior_count, work_order.fetch("workOrderId")]
      end
      links << build_link(requirement, item, role, ctr_id, beh_id, chosen)
    end
    [links, gap_keys]
  end

  def build_link(requirement, item, role, ctr_id, beh_id, work_order)
    ctr_ref = (work_order.dig("contractCoverage", "produces") || []).find { |ref| ref.fetch("id") == ctr_id }
    abort("contract catalog missing #{ctr_id}") unless ctr_ref && @contract_catalog[ctr_id]
    abort("behavior catalog missing #{beh_id}") unless @behavior_catalog[beh_id]
    validation = work_order.fetch("validation").select do |command|
      proves = command.fetch("proves")
      proves.include?(ctr_id) && proves.include?(beh_id)
    end
    evidence = work_order.fetch("evidenceRequirements").select do |entry|
      proves = entry.fetch("proves")
      proves.include?(ctr_id) || proves.include?(beh_id)
    end
    abort("evidence refs missing for #{work_order.fetch("workOrderId")}:#{ctr_id}:#{beh_id}") if evidence.empty?
    row_key = [requirement.fetch("id"), item, ctr_id, beh_id, work_order.fetch("workOrderId")].join("::")
    decisions = work_order.dig("prerequisites", "decisions") || []
    blocked_decision = decisions.any? { |decision| decision.fetch("state") != "confirmed" } || work_order.fetch("blockers").any? { |blocker| blocker.fetch("kind") == "decision" }
    gate_refs = ["release:#{work_order.fetch("releaseTarget")}"]
    gate_refs.concat((work_order.dig("contractCoverage", "requirements") || []).grep(/\AAC-/))
    gate_refs << "AC-23" if requirement.fetch("id") == "MIG-07"
    gate_refs << "nexus-index:#{NEXUS_INDEX_DIGEST}" if ["MIG-07", "AC-23"].include?(requirement.fetch("id"))
    gate_refs.concat(AGGREGATE_ALL_P0_GATE_REFS) if %w[G1 AC-2].include?(requirement.fetch("id"))
    {
      "rowKey" => row_key,
      "requirementId" => requirement.fetch("id"),
      "requirementClass" => requirement.fetch("requirementClass", "functional"),
      "priority" => requirement.fetch("priority", "governance"),
      "ownerItem" => item,
      "ownerRole" => role,
      "ctr" => {
        "id" => ctr_id,
        "version" => ctr_ref.fetch("version"),
        "path" => @contract_catalog.fetch(ctr_id).fetch("path"),
        "digest" => @contract_catalog.fetch(ctr_id).fetch("digest")
      },
      "behavior" => {
        "id" => beh_id,
        "path" => @behavior_catalog.fetch(beh_id).fetch("path"),
        "digest" => @behavior_catalog.fetch(beh_id).fetch("digest")
      },
      "workOrder" => {
        "id" => work_order.fetch("workOrderId"),
        "revision" => work_order.fetch("revision"),
        "artifactState" => work_order.fetch("artifactState"),
        "deliveryPriority" => work_order.fetch("deliveryPriority"),
        "releaseTarget" => work_order.fetch("releaseTarget"),
        "digest" => work_order.fetch("_digest")
      },
      "validationRefs" => validation.map { |command| command.fetch("id") }.uniq.sort,
      "evidenceRefs" => evidence.map { |entry| entry.fetch("id") }.uniq.sort,
      "consumerRefs" => consumer_refs(requirement),
      "gateRefs" => gate_refs.uniq.sort,
      "evidenceState" => "missing",
      "releaseVerdict" => blocked_decision ? "blocked-decision" : "blocked-capability"
    }
  end

  def consumer_refs(requirement)
    return ["governance:#{requirement.fetch("id")}"] unless requirement.fetch("requirementClass", "functional") == "functional"
    refs = requirement.fetch("sourceTags").map do |tag|
      case tag
      when /^F(?:\b|$)/ then "consumer:flyleaf"
      when /^E(?:\b|$)/ then "consumer:elsewhere"
      when /^COL(?:\b|$)/ then "consumer:collision"
      when /^PM(?:\b|$)/ then "consumer:pocket-museum"
      when /^A(?:\b|\()/ then "baseline:adeptify"
      when /^C(?:\b|$)/ then "reference:codepilot-clean-room"
      when /^P(?:\b|$)/ then "reference:pi"
      when /^Q(?:\b|$)/ then "reference:qm"
      when /^H(?:\b|$)/ then "gate:host-conformance"
      when /^N(?:\b|$)/ then "consumer:generic-sdk"
      else "source:#{tag}"
      end
    end
    refs << "baseline:nexus-248:#{NEXUS_INDEX_DIGEST}" if requirement.fetch("id") == "MIG-07"
    refs.uniq.sort
  end

  def fallback_targets(primary, priority)
    candidates = EXPECTED_TARGETS.fetch(primary)
    return ["P2"] if priority == "P2"
    priority == "P1" && candidates.include?("V1.x") ? ["V1.x"] : [candidates.first]
  end

  def parse_governance_table(start_pattern, end_pattern, id_pattern, source_ref)
    text = File.read(path("docs/requirements.md"), encoding: "UTF-8")
    start_index = text.index(start_pattern)
    abort("governance section missing #{start_pattern}") unless start_index
    tail = text[start_index..-1]
    end_match = tail.match(end_pattern)
    body = end_match ? tail[0...end_match.begin(0)] : tail
    rows = []
    body.each_line do |line|
      next unless line.start_with?("|")
      cells = table_cells(line)
      id = cells[0].to_s[id_pattern]
      next unless id
      label = cells[0].sub(id_pattern, "").strip
      text_cells = [label, *cells[1..-1]].reject(&:empty?)
      rows << { "id" => id, "text" => text_cells.join(" | "), "sourceRef" => source_ref }
    end
    rows.sort_by { |row| row.fetch("id") }
  end

  def compile_governance(links)
    goals = parse_governance_table("## 2. 目标与非目标", /^### 2\.2 /m, /\AG(?:10|[1-9])\b/, "docs/requirements.md#2.1")
    non_goals = parse_governance_table("### 2.2 非目标", /^## 3\./m, /\AN(?:10|[1-6]|8|9)\b/, "docs/requirements.md#2.2")
    security = parse_governance_table("## 9. 安全与信任需求", /^## 10\./m, /\ASEC-(?:0[1-9]|1[0-5])\b/, "docs/requirements.md#9")
    acceptance = parse_governance_table("### 10.3 验收标准（V1）", /^## 11\./m, /\AAC-(?:2[0-6]|1[0-9]|[1-9])\b/, "docs/requirements.md#10.3")
    abort("governance inventory count invalid") unless [goals.size, non_goals.size, security.size, acceptance.size] == [10, 9, 15, 26]

    compiled = {
      "goals" => compile_governance_entries(goals, "required", links),
      "nonGoals" => compile_governance_entries(non_goals, "excluded", links),
      "security" => compile_governance_entries(security, "required", links),
      "acceptance" => compile_governance_entries(acceptance, "acceptance-gate", links),
      "decisions" => compile_decisions
    }
    compiled["goals"] = { "sourceSection" => "docs/requirements.md#2.1", "expectedTotal" => 10, "entries" => compiled.fetch("goals") }
    compiled["nonGoals"] = { "sourceSection" => "docs/requirements.md#2.2", "expectedTotal" => 9, "entries" => compiled.fetch("nonGoals") }
    compiled["security"] = { "sourceSection" => "docs/requirements.md#9", "expectedTotal" => 15, "entries" => compiled.fetch("security") }
    compiled["acceptance"] = { "sourceSection" => "docs/requirements.md#10.3", "expectedTotal" => 26, "entries" => compiled.fetch("acceptance") }
    compiled
  end

  def compile_governance_entries(rows, disposition, links)
    rows.map do |row|
      id = row.fetch("id")
      primary = GOVERNANCE_OWNER[id] || "ITEM-01"
      declared = @work_orders.select { |work_order| (work_order.dig("contractCoverage", "requirements") || []).include?(id) }
      required_consumers = Array(GOVERNANCE_CONSUMER[id])
      owner_items = (declared.map { |work_order| work_order.fetch("itemId") } + [primary] + required_consumers).uniq.sort
      gap_keys = []
      row_keys = []
      unless disposition == "excluded"
        requirement = row.merge("requirementClass" => governance_class(id), "priority" => "governance", "sourceTags" => ["governance"])
        ([primary] + required_consumers).uniq.each do |item|
          role = item == primary ? "primary" : "consumer"
          if declared.none? { |work_order| work_order.fetch("itemId") == item }
            gap_keys << add_gap("governance", "missing-work-order", [id, item],
              "Required governance/acceptance #{role} has no exact Work Order declaration.",
              [row.fetch("sourceRef"), "docs/work-orders/#{item}/"])
            next
          end
          trace_links, trace_gap_keys = governance_trace_for(requirement, item, role, declared)
          links.concat(trace_links)
          row_keys.concat(trace_links.map { |link| link.fetch("rowKey") })
          gap_keys.concat(trace_gap_keys)
        end
      end
      {
        "id" => id,
        "text" => row.fetch("text"),
        "sourceRef" => row.fetch("sourceRef"),
        "ownerItems" => owner_items,
        "disposition" => disposition,
        "closureRule" => governance_closure_rule(id, disposition, required_consumers),
        "closureGateRefs" => governance_closure_gate_refs(id, disposition, required_consumers),
        "linkRowKeys" => row_keys.sort,
        "gapIds" => gap_keys.uniq.sort
      }
    end.sort_by { |entry| entry.fetch("id") }
  end

  def governance_class(id)
    return "goal" if id.start_with?("G")
    return "non-goal" if id.start_with?("N")
    return "security" if id.start_with?("SEC-")
    "acceptance"
  end

  def governance_closure_rule(id, disposition, required_consumers)
    return "aggregate-all-P0-links" if %w[G1 AC-2].include?(id)
    return "excluded-boundary" if disposition == "excluded"
    return "primary-plus-consumer-gates" unless required_consumers.empty?
    "all-required-links"
  end

  def governance_closure_gate_refs(id, disposition, required_consumers)
    return AGGREGATE_ALL_P0_GATE_REFS.dup if %w[G1 AC-2].include?(id)
    return ["source-boundary:#{id}"] if disposition == "excluded"
    return ["required-primary-link", "required-consumer-links"].sort unless required_consumers.empty?
    ["required-primary-link"]
  end

  def governance_trace_for(requirement, item, role, declared)
    pairs = pair_hints(item, requirement.fetch("id"))
    return [[], [add_gap("governance", "semantic-ambiguity", [requirement.fetch("id"), item],
      "Governance ID is declared by a Work Order but has no reviewed exact CTR/BEH tuple.",
      [requirement.fetch("sourceRef"), "docs/work-orders/#{item}/"])]] if pairs.empty?
    links = []
    gaps = []
    pairs.each do |contract_number, behavior_number|
      ctr_id = format("CTR-%s-%03d", item, contract_number)
      beh_id = format("BEH-%s-%03d", item, behavior_number)
      candidates = declared.select do |work_order|
        evidence_proves = work_order.fetch("evidenceRequirements").flat_map { |entry| entry.fetch("proves") }
        work_order.fetch("itemId") == item &&
          (work_order.dig("contractCoverage", "produces") || []).any? { |ref| ref.fetch("id") == ctr_id } &&
          (work_order.dig("contractCoverage", "behaviors") || []).include?(beh_id) &&
          work_order.fetch("validation").any? { |command| command.fetch("proves").include?(ctr_id) && command.fetch("proves").include?(beh_id) } &&
          evidence_proves.include?(ctr_id) && evidence_proves.include?(beh_id)
      end
      if candidates.empty?
        gaps << add_gap("governance", "missing-work-order", [requirement.fetch("id"), item, ctr_id, beh_id],
          "No Work Order proves the reviewed governance CTR/BEH tuple.",
          [requirement.fetch("sourceRef"), "docs/work-orders/#{item}/"])
      else
        chosen = candidates.min_by { |work_order| work_order.fetch("workOrderId") }
        links << build_link(requirement, item, role, ctr_id, beh_id, chosen)
      end
    end
    [links, gaps]
  end

  def compile_decisions
    text = File.read(path("docs/development/ssot.md"), encoding: "UTF-8")
    section = text[/^## 6\. 设计阻塞决策.*?(?=^### 6\.1)/m]
    abort("SSOT decision section missing") unless section
    entries = []
    section.each_line do |line|
      next unless line.start_with?("|")
      cells = table_cells(line)
      next unless cells[0]&.match?(/\AD-(?:0[1-9]|1[0-3])\z/)
      entries << {
        "id" => cells[0],
        "question" => cells[1],
        "recommended" => cells[2],
        "state" => cells[2].include?("已确认") ? "confirmed" : "unconfirmed",
        "blockingItems" => cells[3].to_s.split(%r{/}).map(&:strip).reject(&:empty?).sort,
        "sourceRef" => "docs/development/ssot.md#6"
      }
    end
    abort("decision inventory invalid") unless entries.size == 13 && entries.map { |entry| entry.fetch("id") }.uniq.size == 13
    { "expectedTotal" => 13, "entries" => entries.sort_by { |entry| entry.fetch("id") } }
  end

  def validate_work_order_sources
    priority_by_id = @functional.each_with_object({}) { |entry, out| out[entry.fetch("id")] = entry.fetch("priority") }
    work_order_by_id = @work_orders.each_with_object({}) { |work_order, out| out[work_order.fetch("workOrderId")] = work_order }
    ssot_decisions = File.read(path("docs/development/ssot.md"), encoding: "UTF-8").lines.each_with_object({}) do |line, out|
      id = line[/\A\| (D-(?:0[1-9]|1[0-3])) \|/, 1]
      out[id] = { "rowDigest" => sha256_text("#{line.rstrip}\n"), "state" => line.include?("已确认") ? "confirmed" : "unconfirmed" } if id
    end
    mismatches = []
    target_mismatches = []
    drifts = []
    missing_contracts = []
    missing_behaviors = []
    @work_orders.each do |work_order|
      delivery = work_order.fetch("deliveryPriority")
      if delivery != "governance"
        wrong = (work_order.dig("contractCoverage", "requirements") || []).select { |id| priority_by_id[id] && priority_by_id[id] != delivery }
        mismatches << "#{work_order.fetch("workOrderId")}:#{wrong.join(",")}" unless wrong.empty?
      end
      allowed_targets = EXPECTED_TARGETS.fetch(work_order.fetch("itemId"))
      target_mismatches << "#{work_order.fetch("workOrderId")}:#{work_order.fetch("releaseTarget")}" unless allowed_targets.include?(work_order.fetch("releaseTarget"))
      ssot_source = work_order.dig("sourceSnapshot", "ssot")
      unless ssot_source &&
          ssot_source["path"] == "docs/development/ssot.md" &&
          ssot_source["digestScope"] == "registry_row" &&
          ssot_source["anchor"].to_s[/ITEM-(?:0[1-9]|1[0-9]|2[0-9]|30)/] == work_order.fetch("itemId")
        drifts << "#{work_order.fetch("workOrderId")}:ssot-registry-row-scope"
      end
      work_order.fetch("sourceSnapshot").each_value do |source|
        next unless source["path"]
        actual = normalized_source_digest(source)
        drifts << "#{work_order.fetch("workOrderId")}:#{source.fetch("path")}" unless actual == source.fetch("digest")
      end
      ((work_order.dig("contractCoverage", "consumes") || []) + (work_order.dig("contractCoverage", "produces") || [])).each do |contract_ref|
        unless @contract_catalog.key?(contract_ref.fetch("id"))
          missing_contracts << "#{work_order.fetch("workOrderId")}:#{contract_ref.fetch("id")}"
          next
        end
        next unless contract_ref["path"] && File.file?(path(contract_ref.fetch("path")))
        drifts << "#{work_order.fetch("workOrderId")}:#{contract_ref.fetch("id")}" unless sha256_file(contract_ref.fetch("path")) == contract_ref.fetch("digest")
      end
      (work_order.dig("contractCoverage", "behaviors") || []).each do |behavior_id|
        missing_behaviors << "#{work_order.fetch("workOrderId")}:#{behavior_id}" unless @behavior_catalog.key?(behavior_id)
      end
      (work_order.dig("prerequisites", "decisions") || []).each do |decision_ref|
        current = ssot_decisions[decision_ref.fetch("id")]
        source = decision_ref.fetch("source")
        expected_digest = current&.fetch("rowDigest") if source == "docs/development/ssot.md##{decision_ref.fetch("id")}"
        unless current && expected_digest == decision_ref.fetch("digest") && current.fetch("state") == decision_ref.fetch("state")
          drifts << "#{work_order.fetch("workOrderId")}:#{decision_ref.fetch("id")}"
        end
      end
      (work_order.dig("prerequisites", "workOrders") || []).each do |predecessor_ref|
        predecessor = work_order_by_id[predecessor_ref.fetch("workOrderId")]
        unless predecessor && predecessor.fetch("revision") == predecessor_ref.fetch("revision")
          drifts << "#{work_order.fetch("workOrderId")}:#{predecessor_ref.fetch("workOrderId")}@#{predecessor_ref.fetch("revision")}"
        end
      end
    end
    add_gap("P0", "priority-mismatch", mismatches, "Work Order deliveryPriority does not match every §5 requirement it declares.", ["docs/development/ssot.md#6.1:X-09", "docs/work-orders/"]) unless mismatches.empty?
    add_gap("governance", "release-target-mismatch", target_mismatches, "Work Order releaseTarget is outside its Item SSOT milestone/gate.", ["docs/development/ssot.md#2", "docs/development/ssot.md#3", "docs/work-orders/"]) unless target_mismatches.empty?
    add_gap("governance", "source-drift", drifts, "Work Order sourceSnapshot digest differs from the current frozen source file.", ["docs/development/work-order-schema.md", "docs/work-orders/"]) unless drifts.empty?
    add_gap("P0", "missing-contract", missing_contracts, "Work Order references a Contract ID that has no exact definition row or heading in the owning contract.md.", ["docs/items/", "docs/work-orders/"]) unless missing_contracts.empty?
    add_gap("P0", "missing-behavior", missing_behaviors, "Work Order references a Behavior ID that has no exact definition row or heading in the owning behavior.md.", ["docs/items/", "docs/work-orders/"]) unless missing_behaviors.empty?
  end

  def add_global_gaps
    add_gap("P0", "missing-evidence", ["all-draft-work-orders"],
      "All Work Orders are draft and every Evidence Manifest/validation evidence state is missing; no requirement can pass.",
      ["docs/development/ssot.md#8", "docs/work-orders/", "artifacts/evidence/"])
    add_gap("governance", "decision", (1..13).map { |number| format("D-%02d", number) } - ["D-04"],
      "Twelve design decisions remain unconfirmed; affected release slices remain blocked-decision.",
      ["docs/development/ssot.md#6"])
  end

  def add_gap(severity, kind, affected_ids, summary, evidence)
    affected = Array(affected_ids).reject(&:empty?).uniq.sort
    key = [severity, kind, affected.join("\0"), summary].join("\0")
    @gap_drafts << {
      "_key" => key,
      "severity" => severity,
      "kind" => kind,
      "affectedIds" => affected,
      "summary" => summary,
      "evidence" => Array(evidence).uniq.sort,
      "releaseImpact" => kind == "decision" ? "blocked-decision" : "blocked-capability"
    }
    key
  end

  def finalize_gaps
    unique = @gap_drafts.each_with_object({}) { |gap, out| out[gap.fetch("_key")] ||= gap }.values.sort_by { |gap| gap.fetch("_key") }
    id_by_key = {}
    gaps = unique.each_with_index.map do |gap, index|
      id = format("GAP-TRC-%03d", index + 1)
      id_by_key[gap.fetch("_key")] = id
      {
        "id" => id,
        "severity" => gap.fetch("severity"),
        "kind" => gap.fetch("kind"),
        "affectedIds" => gap.fetch("affectedIds"),
        "summary" => gap.fetch("summary"),
        "evidence" => gap.fetch("evidence"),
        "releaseImpact" => gap.fetch("releaseImpact")
      }
    end
    [gaps.sort_by { |gap| gap.fetch("id") }, id_by_key]
  end

  def replace_gap_keys!(entries, id_by_key)
    entries.each do |entry|
      next unless entry["gapIds"]
      entry["gapIds"] = entry.fetch("gapIds").map { |key| id_by_key.fetch(key) }.uniq.sort
    end
  end

  def work_order_summaries
    @work_orders.map do |work_order|
      validation_refs = work_order.fetch("validation").map do |command|
        canonical = {
          "program" => command.fetch("program"), "args" => command.fetch("args"), "cwd" => command.fetch("cwd"),
          "environmentAllowlist" => command.fetch("environmentAllowlist"), "timeoutSeconds" => command.fetch("timeoutSeconds"),
          "expectedExitCodes" => command.fetch("expectedExitCodes")
        }
        { "id" => command.fetch("id"), "commandDigest" => sha256_text(JSON.generate(canonical)), "evidencePath" => command.fetch("evidencePath") }
      end.sort_by { |entry| entry.fetch("id") }
      evidence_refs = work_order.fetch("evidenceRequirements").map do |entry|
        { "id" => entry.fetch("id"), "kind" => entry.fetch("kind"), "state" => "missing" }
      end.sort_by { |entry| entry.fetch("id") }
      {
        "id" => work_order.fetch("workOrderId"),
        "revision" => work_order.fetch("revision"),
        "itemId" => work_order.fetch("itemId"),
        "actionId" => work_order.fetch("actionId"),
        "artifactState" => work_order.fetch("artifactState"),
        "deliveryPriority" => work_order.fetch("deliveryPriority"),
        "releaseTarget" => work_order.fetch("releaseTarget"),
        "digest" => work_order.fetch("_digest"),
        "validationRefs" => validation_refs,
        "evidenceRefs" => evidence_refs,
        "evidenceState" => "missing",
        "evidenceManifestPath" => work_order.dig("handoff", "evidenceManifestPath")
      }
    end.sort_by { |entry| entry.fetch("id") }
  end

  def source_snapshot
    item_paths = Dir[path("docs/items/ITEM-*/*.md")].sort.map { |absolute| absolute.delete_prefix("#{ROOT}/") }
    work_order_paths = @work_orders.map { |work_order| work_order.fetch("_path") }.sort
    nexus = "docs/migration/nexus-feature-disposition.yaml"
    nexus_document = YAML.safe_load(File.read(path(nexus), encoding: "UTF-8"), [], [], true)
    nexus_ids = nexus_document.fetch("features").map { |feature| feature.fetch("featureId") }
    abort("Nexus feature index is not 248 unique exact NX records") unless nexus_ids.size == 248 && nexus_ids.uniq.size == 248 && nexus_ids.all? { |id| id.match?(/\ANX-[A-Z0-9]+-[0-9]{3}\z/) }
    abort("Nexus 248 index digest changed") unless sha256_file(nexus) == NEXUS_INDEX_DIGEST
    {
      "requirements" => { "path" => "docs/requirements.md", "digest" => sha256_file("docs/requirements.md") },
      "architecture" => { "path" => "docs/architecture.md", "digest" => sha256_file("docs/architecture.md") },
      "ssot" => { "path" => "docs/development/ssot.md", "digest" => sha256_file("docs/development/ssot.md") },
      "traceabilitySchema" => { "path" => SCHEMA_PATH, "digest" => sha256_file(SCHEMA_PATH) },
      "compiler" => { "path" => "docs/coverage/generate-traceability.rb", "digest" => sha256_file("docs/coverage/generate-traceability.rb") },
      "itemDocuments" => { "pathGlob" => "docs/items/ITEM-*/*.md", "fileCount" => item_paths.size, "digest" => source_set_digest(item_paths) },
      "workOrders" => { "pathGlob" => "docs/work-orders/ITEM-*/*.json", "fileCount" => work_order_paths.size, "digest" => source_set_digest(work_order_paths) },
      "evidenceManifests" => { "pathGlob" => "artifacts/evidence/work-orders/*.manifest.json", "fileCount" => @evidence_paths.size, "digest" => source_set_digest(@evidence_paths) },
      "nexusFeatureIndex" => { "path" => nexus, "featureCount" => 248, "indexDigest" => NEXUS_INDEX_DIGEST, "fileDigest" => sha256_file(nexus) }
    }
  end

  def validate_manifest!(manifest)
    functional = manifest.dig("inventories", "functional", "entries")
    counts = functional.group_by { |entry| entry.fetch("priority") }.transform_values(&:size)
    abort("functional inventory changed") unless functional.size == 279 && functional.map { |entry| entry.fetch("id") }.uniq.size == 279 && counts == { "P0" => 193, "P1" => 74, "P2" => 12 }
    abort("functional inventory is not canonical-sorted") unless functional.map { |entry| entry.fetch("id") } == functional.map { |entry| entry.fetch("id") }.sort
    rows = manifest.fetch("links")
    gaps_by_id = manifest.fetch("gaps").each_with_object({}) { |gap, out| out[gap.fetch("id")] = gap }
    functional.each do |entry|
      abort("primary owner invalid #{entry.fetch("id")}") unless entry.fetch("ownerItems").count { |item| item == entry.fetch("primaryOwnerItem") } == 1
      primary_links = rows.select { |link| link.fetch("requirementId") == entry.fetch("id") && link.fetch("ownerRole") == "primary" }
      if primary_links.empty? && entry.fetch("gapIds").empty?
        abort("unexplained missing primary link #{entry.fetch("id")}")
      end
      linked_targets = rows.select { |link| entry.fetch("linkRowKeys").include?(link.fetch("rowKey")) }
        .map { |link| link.dig("workOrder", "releaseTarget") }.uniq.sort
      unless linked_targets.empty? || (linked_targets - entry.fetch("releaseTargets")).empty?
        abort("release gate projection incomplete #{entry.fetch("id")}")
      end
      Array(CONSUMER_ONLY[entry.fetch("id")]).each do |consumer|
        consumer_links = rows.select { |link| link.fetch("requirementId") == entry.fetch("id") && link.fetch("ownerItem") == consumer && link.fetch("ownerRole") == "consumer" }
        consumer_gap = entry.fetch("gapIds").map { |gap_id| gaps_by_id.fetch(gap_id) }.any? do |gap|
          gap.fetch("affectedIds").include?(entry.fetch("id")) && gap.fetch("affectedIds").include?(consumer)
        end
        abort("consumer-only link/gap missing #{entry.fetch("id")}:#{consumer}") if consumer_links.empty? && !consumer_gap
      end
    end
    work_orders = manifest.fetch("workOrders")
    abort("duplicate Work Order summary") unless work_orders.map { |work_order| work_order.fetch("id") }.uniq.size == work_orders.size
    abort("Work Orders are not canonical-sorted") unless work_orders.map { |work_order| work_order.fetch("id") } == work_orders.map { |work_order| work_order.fetch("id") }.sort
    abort("this frozen audit requires every Work Order to remain draft") unless work_orders.all? { |work_order| work_order.fetch("artifactState") == "draft" }
    abort("this frozen audit requires every Work Order evidence state to remain missing") unless work_orders.all? { |work_order| work_order.fetch("evidenceState") == "missing" }
    abort("links are not canonical-sorted") unless rows.map { |row| row.fetch("rowKey") } == rows.map { |row| row.fetch("rowKey") }.sort
    abort("gaps are not canonical-sorted") unless manifest.fetch("gaps").map { |gap| gap.fetch("id") } == manifest.fetch("gaps").map { |gap| gap.fetch("id") }.sort
    abort("duplicate row key") unless rows.map { |row| row.fetch("rowKey") }.uniq.size == rows.size
    rows.each do |row|
      expected = [row.fetch("requirementId"), row.fetch("ownerItem"), row.dig("ctr", "id"), row.dig("behavior", "id"), row.dig("workOrder", "id")].join("::")
      abort("row key invalid #{row.fetch("rowKey")}") unless expected == row.fetch("rowKey")
      abort("CTR owner mismatch #{row.fetch("rowKey")}") unless row.dig("ctr", "id").start_with?("CTR-#{row.fetch("ownerItem")}-")
      abort("BEH owner mismatch #{row.fetch("rowKey")}") unless row.dig("behavior", "id").start_with?("BEH-#{row.fetch("ownerItem")}-")
      work_order = work_orders.find { |summary| summary.fetch("id") == row.dig("workOrder", "id") }
      abort("Work Order summary missing #{row.fetch("rowKey")}") unless work_order && work_order.fetch("digest") == row.dig("workOrder", "digest")
      abort("validation ref mismatch #{row.fetch("rowKey")}") unless (row.fetch("validationRefs") - work_order.fetch("validationRefs").map { |ref| ref.fetch("id") }).empty?
      abort("evidence ref mismatch #{row.fetch("rowKey")}") unless (row.fetch("evidenceRefs") - work_order.fetch("evidenceRefs").map { |ref| ref.fetch("id") }).empty?
      abort("release gate missing #{row.fetch("rowKey")}") unless row.fetch("gateRefs").include?("release:#{row.dig("workOrder", "releaseTarget")}")
      abort("forbidden pass verdict") if row.fetch("releaseVerdict") == "pass"
      abort("evidence cannot be accepted") unless row.fetch("evidenceState") == "missing"
    end
    %w[goals security acceptance].each do |inventory_name|
      manifest.dig("inventories", inventory_name, "entries").each do |entry|
        id = entry.fetch("id")
        primary = GOVERNANCE_OWNER.fetch(id, "ITEM-01")
        entry_rows = rows.select { |row| entry.fetch("linkRowKeys").include?(row.fetch("rowKey")) }
        entry_gaps = entry.fetch("gapIds").map { |gap_id| gaps_by_id.fetch(gap_id) }
        primary_ok = entry_rows.any? { |row| row.fetch("ownerItem") == primary && row.fetch("ownerRole") == "primary" } ||
          entry_gaps.any? { |gap| gap.fetch("affectedIds").include?(id) && gap.fetch("affectedIds").include?(primary) }
        abort("governance primary link/gap missing #{id}:#{primary}") unless primary_ok
        Array(GOVERNANCE_CONSUMER[id]).each do |consumer|
          consumer_ok = entry_rows.any? { |row| row.fetch("ownerItem") == consumer && row.fetch("ownerRole") == "consumer" } ||
            entry_gaps.any? { |gap| gap.fetch("affectedIds").include?(id) && gap.fetch("affectedIds").include?(consumer) }
          abort("governance consumer link/gap missing #{id}:#{consumer}") unless consumer_ok
        end
      end
    end
    mig07 = functional.find { |entry| entry.fetch("id") == "MIG-07" }
    abort("MIG-07 Nexus digest gate missing") unless mig07.fetch("linkRowKeys").any? && rows.select { |row| mig07.fetch("linkRowKeys").include?(row.fetch("rowKey")) }.any? { |row| row.fetch("gateRefs").include?("nexus-index:#{NEXUS_INDEX_DIGEST}") }
    {
      "MIG-05" => { "targets" => %w[M6 M8], "owners" => %w[ITEM-21 ITEM-30] },
      "MIG-06" => { "targets" => %w[M2 M3 M8], "owners" => %w[ITEM-04 ITEM-13 ITEM-30] }
    }.each do |id, expected|
      entry = functional.find { |candidate| candidate.fetch("id") == id }
      entry_rows = entry ? rows.select { |row| entry.fetch("linkRowKeys").include?(row.fetch("rowKey")) } : []
      abort("#{id} multi-release target gate invalid") unless entry && entry.fetch("releaseTargets") == expected.fetch("targets")
      abort("#{id} primary/consumer release owners invalid") unless entry_rows.map { |row| row.fetch("ownerItem") }.uniq.sort == expected.fetch("owners")
    end
    ac23 = manifest.dig("inventories", "acceptance", "entries").find { |entry| entry.fetch("id") == "AC-23" }
    abort("AC-23 Nexus digest gate missing") unless ac23 && !ac23.fetch("linkRowKeys").empty? && rows.select { |row| ac23.fetch("linkRowKeys").include?(row.fetch("rowKey")) }.any? { |row| row.fetch("gateRefs").include?("nexus-index:#{NEXUS_INDEX_DIGEST}") }
    ac5 = manifest.dig("inventories", "acceptance", "entries").find { |entry| entry.fetch("id") == "AC-5" }
    ac5_rows = ac5 ? rows.select { |row| ac5.fetch("linkRowKeys").include?(row.fetch("rowKey")) } : []
    abort("AC-5 exact five-domain gate missing") unless ac5_rows.any? do |row|
      row.fetch("ownerItem") == "ITEM-01" && row.dig("ctr", "id") == "CTR-ITEM-01-008" &&
        row.dig("behavior", "id") == "BEH-ITEM-01-015" && row.dig("workOrder", "id") == "WO-ITEM-01-013"
    end
    %w[G1 AC-2].each do |id|
      inventory_name = id == "G1" ? "goals" : "acceptance"
      entry = manifest.dig("inventories", inventory_name, "entries").find { |candidate| candidate.fetch("id") == id }
      entry_rows = entry ? rows.select { |row| entry.fetch("linkRowKeys").include?(row.fetch("rowKey")) } : []
      exact_row = entry_rows.find do |row|
        row.fetch("ownerItem") == "ITEM-01" && row.fetch("ownerRole") == "primary" &&
          row.dig("ctr", "id") == "CTR-ITEM-01-002" &&
          row.dig("behavior", "id") == "BEH-ITEM-01-008" &&
          row.dig("workOrder", "id") == "WO-ITEM-01-004"
      end
      abort("#{id} aggregate closure rule missing") unless entry &&
        entry.fetch("closureRule") == "aggregate-all-P0-links" &&
        entry.fetch("closureGateRefs") == AGGREGATE_ALL_P0_GATE_REFS && exact_row &&
        (AGGREGATE_ALL_P0_GATE_REFS - exact_row.fetch("gateRefs")).empty?
      abort("#{id} aggregate gate cannot pass without accepted P0 evidence") unless
        exact_row.fetch("evidenceState") == "missing" &&
          %w[blocked-decision blocked-capability].include?(exact_row.fetch("releaseVerdict"))
    end
    ac24 = manifest.dig("inventories", "acceptance", "entries").find { |entry| entry.fetch("id") == "AC-24" }
    ac24_rows = ac24 ? rows.select { |row| ac24.fetch("linkRowKeys").include?(row.fetch("rowKey")) } : []
    abort("AC-24 primary/consumer gates missing") unless ac24 &&
      ac24_rows.any? { |row| row.fetch("ownerItem") == "ITEM-01" && row.fetch("ownerRole") == "primary" && row.dig("ctr", "id") == "CTR-ITEM-01-007" && row.dig("behavior", "id") == "BEH-ITEM-01-014" && row.dig("workOrder", "id") == "WO-ITEM-01-012" } &&
      ac24_rows.any? { |row| row.fetch("ownerItem") == "ITEM-30" && row.fetch("ownerRole") == "consumer" && row.dig("ctr", "id") == "CTR-ITEM-30-012" && row.dig("behavior", "id") == "BEH-ITEM-30-014" && row.dig("workOrder", "id") == "WO-ITEM-30-008" }
    abort("release must remain blocked") unless %w[blocked-decision blocked-capability].include?(manifest.dig("release", "verdict")) && manifest.dig("release", "p0PassCount") == 0
    true
  end

  def summary(manifest)
    functional = manifest.dig("inventories", "functional", "entries")
    {
      "functional" => functional.size,
      "priorityCounts" => functional.group_by { |entry| entry.fetch("priority") }.transform_values(&:size),
      "links" => manifest.fetch("links").size,
      "workOrders" => manifest.fetch("workOrders").size,
      "gaps" => manifest.fetch("gaps").size,
      "releaseVerdict" => manifest.dig("release", "verdict")
    }
  end
end

compiler = TraceabilityCompiler.new
if ARGV == ["--check"]
  compiler.check!(File.read(File.join(TraceabilityCompiler::ROOT, TraceabilityCompiler::MANIFEST_PATH), encoding: "UTF-8"))
elsif ARGV.empty?
  STDOUT.write(compiler.compile)
else
  abort("usage: ruby docs/coverage/generate-traceability.rb [--check]")
end
