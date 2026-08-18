//! Host-private single-address classifier. No resolver, no socket.

#![allow(dead_code)]

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AddressVerdict {
    Public,
    Denied(&'static str),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct AddressFault {
    pub code: &'static str,
}

pub fn classify_network_address(octets: &[u8]) -> Result<AddressVerdict, AddressFault> {
    if let Ok(v4) = <[u8; 4]>::try_from(octets) {
        return Ok(classify_v4(v4));
    }
    if let Ok(v6) = <[u8; 16]>::try_from(octets) {
        return Ok(classify_v6(v6));
    }
    Err(AddressFault {
        code: "MODEL_INPUT_INVALID",
    })
}

fn classify_v6(octets: [u8; 16]) -> AddressVerdict {
    if octets[..10] == [0; 10] && octets[10] == 255 && octets[11] == 255 {
        return classify_v4([octets[12], octets[13], octets[14], octets[15]]);
    }
    if octets == [0; 16] {
        return AddressVerdict::Denied("unspecified");
    }
    if octets[..15] == [0; 15] && octets[15] == 1 {
        return AddressVerdict::Denied("loopback");
    }
    if octets[0] & 0xfe == 0xfc {
        return AddressVerdict::Denied("private");
    }
    if octets[0] == 0xfe && octets[1] & 0xc0 == 0x80 {
        return AddressVerdict::Denied("link_local");
    }
    if octets[0] == 0xff {
        return AddressVerdict::Denied("multicast");
    }
    if octets[0] == 0x20 && octets[1] == 0x01 && octets[2] == 0x0d && octets[3] == 0xb8 {
        return AddressVerdict::Denied("documentation");
    }
    AddressVerdict::Public
}

fn classify_v4(octets: [u8; 4]) -> AddressVerdict {
    // First match wins. metadata is a /32 inside link_local /16.
    if octets == [169, 254, 169, 254] {
        return AddressVerdict::Denied("metadata");
    }
    if octets[0] == 0 {
        return AddressVerdict::Denied("unspecified");
    }
    if octets[0] == 127 {
        return AddressVerdict::Denied("loopback");
    }
    if octets[0] == 10
        || (octets[0] == 172 && octets[1] & 0xf0 == 16)
        || (octets[0] == 192 && octets[1] == 168)
    {
        return AddressVerdict::Denied("private");
    }
    if octets[0] == 169 && octets[1] == 254 {
        return AddressVerdict::Denied("link_local");
    }
    if octets[0] == 100 && octets[1] & 0xc0 == 64 {
        return AddressVerdict::Denied("carrier_nat");
    }
    if octets[0] & 0xf0 == 224 {
        return AddressVerdict::Denied("multicast");
    }
    if (octets[0] == 192 && octets[1] == 0 && octets[2] == 2)
        || (octets[0] == 198 && octets[1] == 51 && octets[2] == 100)
        || (octets[0] == 203 && octets[1] == 0 && octets[2] == 113)
    {
        return AddressVerdict::Denied("documentation");
    }
    if octets[0] == 198 && octets[1] & 0xfe == 18 {
        return AddressVerdict::Denied("benchmark");
    }
    if octets[0] & 0xf0 == 240 {
        return AddressVerdict::Denied("reserved");
    }
    AddressVerdict::Public
}
