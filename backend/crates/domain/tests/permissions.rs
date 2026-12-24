use mahalli_domain::permissions::Role::{Cashier, Manager, Owner};

#[test]
fn an_owner_reaches_every_branch_and_others_only_the_given_ones() {
    for (role, given, reaches) in [
        (Owner, false, true),
        (Owner, true, true),
        (Manager, true, true),
        (Manager, false, false),
        (Cashier, true, true),
        (Cashier, false, false),
    ] {
        assert_eq!(role.reaches_branch(given), reaches, "{role:?} given={given}");
    }
}

#[test]
fn a_cashier_works_at_the_till_only() {
    assert!(Owner.uses_portal());
    assert!(Manager.uses_portal());
    assert!(!Cashier.uses_portal());
}

#[test]
fn a_role_has_one_name_in_json_and_in_the_database() {
    for role in [Owner, Manager, Cashier] {
        assert_eq!(serde_json::to_value(role).unwrap(), role.as_str());
        assert_eq!(role.as_str().parse(), Ok(role));
    }
    assert!("admin".parse::<mahalli_domain::permissions::Role>().is_err());
}
