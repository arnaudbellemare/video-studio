// swift-tools-version: 6.1

import PackageDescription

// studio-asr: on-device word timestamps (Parakeet via Voice Commander's CommanderASR,
// Apache-2.0) for customer-recorded voiceovers. Sources/CommanderASR is a symlink made
// by scripts/build-asr.sh; its LICENSE and NOTICE travel with it.
let package = Package(
    name: "StudioASR",
    platforms: [.macOS(.v14)],
    products: [
        .executable(name: "studio-asr", targets: ["StudioASR"])
    ],
    targets: [
        .target(
            name: "CommanderASR",
            path: "Sources/CommanderASR",
            exclude: ["NOTICE.md", "LICENSE"]
        ),
        .executableTarget(
            name: "StudioASR",
            dependencies: ["CommanderASR"],
            path: "Sources/StudioASR"
        ),
    ]
)
