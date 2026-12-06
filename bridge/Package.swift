// swift-tools-version: 6.2
import PackageDescription

let package = Package(
  name: "AkiWispBridge",
  platforms: [.macOS(.v26)],
  products: [
    .executable(name: "akiwisp-bridge", targets: ["AkiWispBridge"]),
  ],
  targets: [
    .executableTarget(
      name: "AkiWispBridge",
      path: "Sources/AkiWispBridge"
    ),
  ]
)
