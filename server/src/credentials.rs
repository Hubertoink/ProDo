//! Authenticated storage for private credentials. Each integration has its own
//! server secret, kept outside the database. The context binds a row to its owner.
use super::*;
use base64::{engine::general_purpose::STANDARD, Engine};
use ring::{
    aead::{Aad, LessSafeKey, Nonce, UnboundKey, AES_256_GCM},
    rand::{SecureRandom, SystemRandom},
};

pub struct Cipher(LessSafeKey);

impl Cipher {
    pub fn from_env(name: &str) -> Option<Self> {
        let bytes = STANDARD.decode(env::var(name).ok()?.trim()).ok()?;
        Some(Self(LessSafeKey::new(
            UnboundKey::new(&AES_256_GCM, &bytes).ok()?,
        )))
    }

    pub fn seal(&self, context: &str, data: &Value) -> Res<Vec<u8>> {
        let mut nonce = [0u8; 12];
        SystemRandom::new().fill(&mut nonce).map_err(|_| FAILED)?;
        let mut bytes = serde_json::to_vec(data).map_err(|_| FAILED)?;
        self.0
            .seal_in_place_append_tag(
                Nonce::assume_unique_for_key(nonce),
                Aad::from(context.as_bytes()),
                &mut bytes,
            )
            .map_err(|_| FAILED)?;
        Ok([nonce.as_slice(), &bytes].concat())
    }

    pub fn open(&self, context: &str, mut bytes: Vec<u8>) -> Option<Value> {
        let (prefix, data) = bytes.split_at_mut_checked(12)?;
        let nonce = Nonce::try_assume_unique_for_key(prefix).ok()?;
        let open = self
            .0
            .open_in_place(nonce, Aad::from(context.as_bytes()), data)
            .ok()?;
        serde_json::from_slice(open).ok()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn encrypted_credentials_require_the_same_owner_and_service() {
        let cipher = Cipher(LessSafeKey::new(
            UnboundKey::new(&AES_256_GCM, &[9; 32]).unwrap(),
        ));
        let value = json!("test-provider-key");
        let bytes = cipher.seal("a:openai", &value).ok().unwrap();
        assert_eq!(cipher.open("a:openai", bytes.clone()), Some(value));
        assert!(cipher.open("b:openai", bytes.clone()).is_none());
        assert!(cipher.open("a:pexafy", bytes).is_none());
    }
}
