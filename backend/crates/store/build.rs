fn main() {
    // Without this a new migration alone does not rebuild the crate that embeds them.
    println!("cargo:rerun-if-changed=migrations");
}
