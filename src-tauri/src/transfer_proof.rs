//! HMAC-SHA256 proof bound to one vault session and this sidecar process.
use sha2::{Digest, Sha256};
fn mac(key: &[u8], message: &[u8]) -> String {
    let mut block = [0u8; 64];
    if key.len() > 64 { block[..32].copy_from_slice(&Sha256::digest(key)); }
    else { block[..key.len()].copy_from_slice(key); }
    let mut inner = [0x36u8; 64];
    let mut outer = [0x5cu8; 64];
    for i in 0..64 { inner[i] ^= block[i]; outer[i] ^= block[i]; }
    let mut first = Sha256::new(); first.update(inner); first.update(message);
    let mut second = Sha256::new(); second.update(outer); second.update(first.finalize());
    second.finalize().iter().map(|b| format!("{b:02x}")).collect()
}
pub fn session_proof(secret: &str, account: &str, token: &str) -> String {
    let hash = Sha256::digest(token.as_bytes()).iter().map(|b| format!("{b:02x}")).collect::<String>();
    mac(secret.as_bytes(), format!("yh-split-v1\0{account}\0{hash}").as_bytes())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rfc4231_hmac_sha256() {
        assert_eq!(mac(&[0x0b;20],b"Hi There"),"b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7");
        assert_eq!(mac(&[0xaa;131],b"Test Using Larger Than Block-Size Key - Hash Key First"),"60e431591ee0b67f0d8a26aacbf5b77f8e0bc6213728c5140546040f0ee37f54");
    }
}
