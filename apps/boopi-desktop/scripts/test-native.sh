#!/bin/sh
set -eu
cd "$(dirname "$0")/../src-tauri"
runner_dir=$(mktemp -d /tmp/boopi-native-checks.XXXXXX)
trap 'rm -rf "$runner_dir"' EXIT
xcrun swiftc -swift-version 5 -parse-as-library native/Model.swift native/Bridge.swift native/Pet.swift native/Companion.swift native/Settings.swift native/Tests.swift -o "$runner_dir/tests"
"$runner_dir/tests"
