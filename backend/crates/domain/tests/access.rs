use mahalli_domain::access::{Branch, Denied, Member, Role};
use uuid::Uuid;

const OURS: Uuid = Uuid::from_u128(1);
const THEIRS: Uuid = Uuid::from_u128(2);
const GIVEN: Branch = Branch {
    account: OURS,
    id: Uuid::from_u128(11),
};
const NOT_GIVEN: Branch = Branch {
    account: OURS,
    id: Uuid::from_u128(12),
};
const FOREIGN: Branch = Branch {
    account: THEIRS,
    id: Uuid::from_u128(13),
};

fn member(role: Role) -> Member {
    Member {
        account: OURS,
        role,
        branches: vec![GIVEN.id],
    }
}

#[test]
fn an_owner_sees_every_branch_of_the_account() {
    assert_eq!(member(Role::Owner).may_see(GIVEN), Ok(()));
    assert_eq!(member(Role::Owner).may_see(NOT_GIVEN), Ok(()));
}

#[test]
fn a_manager_sees_only_the_branches_given() {
    assert_eq!(member(Role::Manager).may_see(GIVEN), Ok(()));
    assert_eq!(member(Role::Manager).may_see(NOT_GIVEN), Err(Denied::Forbidden));
}

#[test]
fn a_cashier_works_at_the_till_only() {
    assert_eq!(member(Role::Cashier).may_see(GIVEN), Err(Denied::Forbidden));
}

#[test]
fn nobody_learns_that_a_branch_of_another_account_is_there() {
    for role in [Role::Owner, Role::Manager, Role::Cashier] {
        let mut member = member(role);
        member.branches.push(FOREIGN.id);
        assert_eq!(member.may_see(FOREIGN), Err(Denied::NotFound));
    }
}

#[test]
fn only_owners_and_managers_use_the_portal() {
    assert!(Role::Owner.uses_portal());
    assert!(Role::Manager.uses_portal());
    assert!(!Role::Cashier.uses_portal());
}

#[test]
fn a_role_has_one_name_in_json_and_in_the_database() {
    for role in [Role::Owner, Role::Manager, Role::Cashier] {
        assert_eq!(serde_json::to_value(role).unwrap(), role.as_str());
        assert_eq!(role.as_str().parse(), Ok(role));
    }
    assert!("admin".parse::<Role>().is_err());
}
