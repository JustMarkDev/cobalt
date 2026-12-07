import Base
import ./main.bend as R

# Laws are the specification. They are written against the reference model
# in main.bend and must not be weakened to fit an implementation.

# An owner may write exactly the well-formed refs: valid_ref is the
# authorization boundary, not a separate suggestion.
law owner_writes_valid_refs:
  for ref: R.Ref
  {R.may_write(R.Owner{}, ref) == R.valid_ref(ref) : Bool}

# No outside identity may write any ref, valid or malformed.
law outside_never_writes:
  for ref: R.Ref
  {R.may_write(R.Outside{}, ref) == False{} : Bool}

# A member may write the ordinary main ref. This keeps the model from
# satisfying the negative laws by refusing everyone.
law member_writes_main:
  {R.may_write(R.Member{}, R.Main{}) == True{} : Bool}

# A member may not write a secret ref.
law member_never_writes_secret:
  {R.may_write(R.Member{}, R.Secret{}) == False{} : Bool}

# Malformed refs are refused for every role. This is the ref-validation
# half of the function: a permission grant cannot make a malformed ref
# writable.
law malformed_never_writes:
  for role: R.Role
  {R.may_write(role, R.Malformed{}) == False{} : Bool}
