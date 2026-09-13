use std::{env, path::PathBuf, process::Command};
fn main() {
    println!("cargo:rerun-if-changed=native");
    if env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        let out = PathBuf::from(env::var("OUT_DIR").unwrap());
        let arch = if env::var("CARGO_CFG_TARGET_ARCH").unwrap() == "aarch64" {
            "arm64"
        } else {
            "x86_64"
        };
        let status = Command::new("xcrun")
            .args([
                "swiftc",
                "-emit-library",
                "-static",
                "-parse-as-library",
                "-swift-version",
                "5",
                "-module-name",
                "BoopiNative",
                "-target",
                &format!("{arch}-apple-macosx12.0"),
            ])
            .args([
                "native/Model.swift",
                "native/Bridge.swift",
                "native/Pet.swift",
                "native/Companion.swift",
                "native/Settings.swift",
            ])
            .arg("-o")
            .arg(out.join("libBoopiNative.a"))
            .status()
            .expect("Swift compiler is required");
        assert!(status.success(), "Native Boopi compilation failed");
        println!("cargo:rustc-link-search=native={}", out.display());
        println!("cargo:rustc-link-lib=static=BoopiNative");
        println!("cargo:rustc-link-search=native=/usr/lib/swift");
        let toolchain = Command::new("xcrun")
            .args(["--find", "swiftc"])
            .output()
            .unwrap();
        let swiftc = PathBuf::from(String::from_utf8(toolchain.stdout).unwrap().trim());
        println!(
            "cargo:rustc-link-search=native={}",
            swiftc
                .parent()
                .unwrap()
                .parent()
                .unwrap()
                .join("lib/swift/macosx")
                .display()
        );
        for lib in [
            "swiftCore",
            "swiftFoundation",
            "swiftDispatch",
            "swiftObjectiveC",
            "swiftAppKit",
            "swiftQuartzCore",
            "swiftDarwin",
            "swiftCoreFoundation",
            "swiftCoreGraphics",
            "swiftIOKit",
            "swiftXPC",
        ] {
            println!("cargo:rustc-link-lib={lib}");
        }
        for framework in [
            "AppKit",
            "Foundation",
            "Carbon",
            "QuartzCore",
            "ImageIO",
            "CoreGraphics",
        ] {
            println!("cargo:rustc-link-lib=framework={framework}");
        }
        println!("cargo:rustc-link-arg=-Wl,-rpath,/usr/lib/swift");
    }
    tauri_build::build()
}
