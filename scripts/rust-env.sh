# Coloca o LLVM-MinGW (clang) e o cargo no PATH para compilar com o toolchain gnullvm.
D=$(ls -d "$LOCALAPPDATA"/Microsoft/WinGet/Packages/MartinStorsjo.LLVM-MinGW*/*/ 2>/dev/null | head -1)
export PATH="${D}bin:$HOME/.cargo/bin:$PATH"
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$LOCALAPPDATA/ph-target}"
