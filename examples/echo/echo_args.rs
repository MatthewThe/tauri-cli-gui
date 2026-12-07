// Dummy backend for CI: prints its arguments, one per line. Build with
// rustc -o <dir>/echo_args examples/echo/echo_args.rs
fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.iter().any(|a| a == "--help") {
        println!("usage: echo_args [--files F...] [--out DIR] [--count N] [--verbose]");
        return;
    }
    for a in args {
        println!("{a}");
    }
}
