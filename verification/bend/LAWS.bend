import Base
import ./main.bend as R

law owner_writes_valid_refs:
  for ref: R.Ref
  {R.may_write(R.Owner{}, ref) == R.valid_ref(ref) : Bool}

law outside_never_writes:
  for ref: R.Ref
  {R.may_write(R.Outside{}, ref) == False{} : Bool}

law member_writes_main:
  {R.may_write(R.Member{}, R.Main{}) == True{} : Bool}

law member_never_writes_secret:
  {R.may_write(R.Member{}, R.Secret{}) == False{} : Bool}

law malformed_never_writes:
  for role: R.Role
  {R.may_write(role, R.Malformed{}) == False{} : Bool}
